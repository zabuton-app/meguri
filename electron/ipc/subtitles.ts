// The cues of one embedded text subtitle track over a time window, shared by
// the local file_subtitles handler and the remote channel of the same name.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Semaphore } from "../core/concurrency.js";
import { FFMPEG, LIBRARY_INPUT_ARGS } from "../core/ffmpeg-paths.js";
import type { Core } from "../core/index.js";
import * as q from "../core/queries.js";
import {
  SUBTITLE_WINDOW_SECONDS,
  isTextSubtitle,
  readEmbeddedTracks,
  readWebVtt,
  type SubtitleCue,
} from "../../shared/embeddedSubtitles.js";
import { ensureFileInsideRoot } from "./helpers.js";

const execFileAsync = promisify(execFile);
const subtitleSlots = new Semaphore(2);
// The overlap covers cues that begin before a boundary or span it.
const SUBTITLE_OVERLAP_SECONDS = 30;

export async function subtitleCues(
  core: Core,
  id: number,
  track: number,
  windowStart: number,
): Promise<SubtitleCue[]> {
  const file = q.fileDetail(core.db, id);
  if (file?.kind !== "video") throw new Error("Unsupported subtitle track");
  const abs = await ensureFileInsideRoot(core, id);
  const selected = readEmbeddedTracks(file.meta, "subtitle")[track];
  if (!selected || !isTextSubtitle(selected.codec))
    throw new Error("Unsupported subtitle track");
  const release = await subtitleSlots.acquire({ maxWaiting: 4 });
  try {
    const { stdout } = await execFileAsync(
      FFMPEG,
      [
        "-nostdin",
        "-v",
        "error",
        "-ss",
        String(Math.max(0, windowStart - SUBTITLE_OVERLAP_SECONDS)),
        "-copyts",
        "-start_at_zero",
        ...LIBRARY_INPUT_ARGS,
        "-i",
        abs,
        "-map",
        `0:s:${track}`,
        "-to",
        String(
          windowStart + SUBTITLE_WINDOW_SECONDS + SUBTITLE_OVERLAP_SECONDS,
        ),
        "-f",
        "webvtt",
        "pipe:1",
      ],
      { timeout: 30_000, maxBuffer: 4 * 1024 * 1024 },
    );
    return readWebVtt(stdout);
  } finally {
    release();
  }
}

// Metadata extraction (ffprobe) and thumbnail generation (ffmpeg), with the
// bundled binaries or the system ones a package names (see ffmpeg-paths.ts).
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promises as fsPromises } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { FFMPEG, FFPROBE, LIBRARY_INPUT_ARGS } from "./ffmpeg-paths.js";
import { DECODE_FFMPEG_THREADS } from "./mediaConcurrency.js";
import { readExif, type ExifResult } from "./exif.js";
import type { PhotoExif } from "../../shared/photoInfo.js";
import log from "./logger.js";
import type { Kind } from "./types.js";

const execFileAsync = promisify(execFile);

export const THUMB_MAX = 480;

export interface ExtractedMeta {
  width: number | null;
  height: number | null;
  duration: number | null;
  codec: string | null;
  fps: number | null;
  capturedAt: number | null;
  raw: unknown;
  /** A photo's EXIF (see ExifResult); always null for video and audio. */
  exif: PhotoExif | null;
}

interface FfprobeStream {
  index?: number;
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  duration?: string;
  avg_frame_rate?: string;
  nb_frames?: string;
  disposition?: { attached_pic?: number; default?: number };
  tags?: { creation_time?: string };
}

interface FfprobeFormat {
  duration?: string;
  tags?: { creation_time?: string };
}

interface FfprobeOutput {
  streams?: FfprobeStream[];
  format?: FfprobeFormat;
}

function parseRational(s: string | undefined): number | null {
  if (!s) return null;
  const [n, d] = s.split("/");
  const nn = Number(n);
  const dd = Number(d ?? "1");
  if (!isFinite(nn) || !dd) return null;
  return nn / dd;
}

function parseDate(s: string | undefined): number | null {
  if (!s) return null;
  const t = Date.parse(s.replace(/(\d{4}):(\d{2}):(\d{2})/, "$1-$2-$3"));
  return isNaN(t) ? null : Math.floor(t / 1000);
}

/** Frame rate of the stream that describes the file, or null when it has none.
 *  Audio has no frame rate, and neither do stills: ffprobe 6 and later report a
 *  default 25/1 for single images (4.x said 0/0), which is not a property of the
 *  file. An animated image keeps its real rate: a GIF with more than one frame, or
 *  an APNG (whose demuxer reports no `nb_frames`, and which ffprobe only names
 *  `apng` when the file carries animation control). */
function frameRate(kind: Kind, v: FfprobeStream | undefined): number | null {
  if (kind === "video") return parseRational(v?.avg_frame_rate);
  const animated = Number(v?.nb_frames) > 1 || v?.codec_name === "apng";
  if (kind === "image" && animated) return parseRational(v?.avg_frame_rate);
  return null;
}

/** Get metadata via ffprobe (video, image, and audio). Returns empty meta on failure.
 *
 *  `kind` selects which stream describes the file. For audio it must be the audio
 *  stream: an MP3 carrying embedded cover art also has a video stream, and reading it
 *  would record the jacket's dimensions as the track's own and `mjpeg` as its codec. */
export async function extractMeta(
  file: string,
  kind: Kind,
  signal?: AbortSignal,
): Promise<ExtractedMeta> {
  // A photo's EXIF is read alongside ffprobe and kept whichever of the two
  // fails: a picture ffprobe cannot read can still say when it was taken.
  const [probed, exif] = await Promise.all([
    probe(file, kind, signal),
    kind === "image"
      ? readExif(file)
      : Promise.resolve<ExifResult>({ exif: null, capturedAt: null }),
  ]);
  return {
    ...probed,
    // EXIF first: a still's ffprobe tags rarely carry a date, and when they
    // do it is a container's, not the camera's.
    capturedAt: exif.capturedAt ?? probed.capturedAt,
    exif: exif.exif,
  };
}

async function probe(
  file: string,
  kind: Kind,
  signal?: AbortSignal,
): Promise<Omit<ExtractedMeta, "exif">> {
  const empty: Omit<ExtractedMeta, "exif"> = {
    width: null,
    height: null,
    duration: null,
    codec: null,
    fps: null,
    capturedAt: null,
    raw: null,
  };
  try {
    const { stdout } = await execFileAsync(
      FFPROBE,
      [
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        ...LIBRARY_INPUT_ARGS,
        file,
      ],
      // timeout guards against a corrupt/huge/network-FS file hanging ffprobe and
      // pinning a pool worker slot forever (stalls the whole thumbnail phase). On
      // timeout execFile rejects, and the catch below returns `empty` — same as any
      // other probe failure, so the file is left as-is and retried on the next scan.
      { maxBuffer: 8 * 1024 * 1024, timeout: 60_000, signal },
    );
    const json = JSON.parse(stdout) as FfprobeOutput;
    const streams = json.streams ?? [];
    const wantAudio = kind === "audio";
    // A video's embedded cover picture (attached_pic) can come before the
    // picture itself; its codec and size describe the artwork.
    const v = streams.find((s) =>
      wantAudio
        ? s.codec_type === "audio"
        : s.codec_type === "video" && s.disposition?.attached_pic !== 1,
    );
    const fmt = json.format ?? {};
    const tiled = kind === "image" && isTiledImage(streams);
    // Audio has no intrinsic dimensions. Left null even when the file embeds
    // cover art, whose size describes the artwork and not the track. A tiled
    // image's streams each describe one tile (see isTiledImage).
    const sized = !wantAudio && !tiled;
    return {
      // `|| null`: ffprobe 6.1 reports a tiled AVIF as one 0x0 stream.
      width: sized ? v?.width || null : null,
      height: sized ? v?.height || null : null,
      duration: fmt.duration
        ? Number(fmt.duration)
        : v?.duration
          ? Number(v.duration)
          : null,
      codec: v?.codec_name ?? null,
      fps: frameRate(kind, v),
      capturedAt:
        parseDate(fmt.tags?.creation_time) ??
        parseDate(v?.tags?.creation_time) ??
        null,
      // A 48MP phone photo has 192 tiles, ~175KB of near-identical stream
      // entries in files.meta; one stands for them all.
      raw: tiled ? { ...json, streams: [v] } : json,
    };
  } catch (err) {
    warnIfProbeUnavailable(err);
    return empty;
  }
}

/** A HEIF/AVIF grid image (what phone cameras write): ffprobe lists each tile
 *  (512x512 on an iPhone) as its own video stream, none marked default, and the
 *  full size only in a stream group, which this probe does not ask for. Its
 *  size is left unknown so the thumbnail pass treats it as a large image. A
 *  plain HEIF, and each stream of an animated AVIF, is marked default. */
function isTiledImage(streams: FfprobeStream[]): boolean {
  const video = streams.filter((s) => s.codec_type === "video");
  return video.length > 1 && !video.some((s) => s.disposition?.default === 1);
}

let probeUnavailableWarned = false;

/** Logs once when ffprobe itself could not be started, as opposed to a probe that
 *  ran and failed on one file. The bundled binary is fetched for a single arch at
 *  install time, so a missing or wrong-arch binary (an unpinned cross build, or
 *  node_modules shared with a host of another arch) would otherwise leave every
 *  file's metadata null with nothing in the log. Only spawn errors (ENOENT, EACCES,
 *  ENOEXEC) count; a non-zero exit, a timeout or an abort is a per-file outcome.
 *  With MEGURI_FFMPEG_DIR set, it is how a missing system FFmpeg shows up. */
function warnIfProbeUnavailable(err: unknown): void {
  if (probeUnavailableWarned) return;
  const e = err as NodeJS.ErrnoException | null;
  if (!e?.syscall?.startsWith("spawn")) return;
  probeUnavailableWarned = true;
  log.warn(`ffprobe could not be started (${e.code}): ${FFPROBE}`);
}

/** The ffprobe stream index of a file's embedded cover picture, or null if it has
 *  none.
 *
 *  Keys on `disposition.attached_pic` rather than "has a video stream", because a
 *  mis-tagged file (a real video with an audio-ish extension, or an mp3 muxed with
 *  an actual moving stream) would otherwise be treated as artwork and produce a
 *  thumbnail from an arbitrary frame. `attached_pic` is exactly the flag ffmpeg
 *  sets for ID3v2 APIC / MP4 covr / FLAC METADATA_BLOCK_PICTURE payloads.
 *
 *  Returns the *index* rather than a boolean because a file can hold both a real
 *  video stream and a cover; `-map 0:v:0` would then pick the moving one. The
 *  absolute index pins the exact stream. Note ffmpeg's `m:disposition:attached_pic`
 *  map syntax is not available in the bundled build, hence the explicit index.
 *
 *  Takes the already-probed JSON so callers don't pay for a second ffprobe run. */
export function coverArtStreamIndex(raw: unknown): number | null {
  const streams = (raw as FfprobeOutput | null)?.streams;
  if (!Array.isArray(streams)) return null;
  const cover = streams.find(
    (s) => s.codec_type === "video" && s.disposition?.attached_pic === 1,
  );
  return typeof cover?.index === "number" ? cover.index : null;
}

/** The codec a scan stores for a video (see extractMeta): its first video
 *  stream's that is not a cover picture. Takes the already-probed JSON, like
 *  coverArtStreamIndex. */
export function videoCodecOf(raw: unknown): string | null {
  const streams = (raw as FfprobeOutput | null)?.streams;
  if (!Array.isArray(streams)) return null;
  return (
    streams.find(
      (s) => s?.codec_type === "video" && s.disposition?.attached_pic !== 1,
    )?.codec_name ?? null
  );
}

// How many seconds of margin to leave when doing the coarse pre-input seek of the hybrid
// thumbnail seek. The fine post-input seek then decodes that much (worst case) to land on
// the exact target frame. Tuned to comfortably cover typical GOP lengths (1–4 s).
const THUMB_SEEK_MARGIN_SEC = 5;

/** Generate a webp thumbnail. For both images and videos, ffmpeg downscales a representative
 *  frame → webp.
 *
 *  When `offsetSec` is provided for a video, we use a HYBRID seek:
 *    `-ss <offset - MARGIN>` BEFORE `-i` does a cheap keyframe-accurate seek that lands
 *    just before the target, then `-ss <MARGIN>` AFTER `-i` advances frame-by-frame to
 *    the exact target. This keeps us close to the picked frame while avoiding the failure
 *    mode of pure post-input seek on some containers (mkv/avi/wmv/flv/ts), which can
 *    return zero frames when ffmpeg can't establish a usable timeline from the input.
 *    On failure, we fall back once to pre-input-only seek (keyframe-accurate but always
 *    yields a frame) so the user still gets a usable thumbnail.
 *
 *  For audio the "frame" is the embedded cover picture, and `coverStreamIndex` (from
 *  `coverArtStreamIndex()`) selects it. There is no seek and no fallback, since an
 *  attached picture is a single still. Audio without an index generates nothing. */
export async function generateThumb(
  src: string,
  kind: Kind,
  dest: string,
  signal?: AbortSignal,
  offsetSec?: number,
  coverStreamIndex?: number,
): Promise<boolean> {
  if (kind === "audio") {
    if (coverStreamIndex == null) return false;
    return runFfmpegThumb(
      src,
      kind,
      dest,
      signal,
      undefined,
      false,
      coverStreamIndex,
    );
  }
  const useOffset =
    kind === "video" &&
    typeof offsetSec === "number" &&
    Number.isFinite(offsetSec) &&
    offsetSec >= 0;
  if (
    await runFfmpegThumb(
      src,
      kind,
      dest,
      signal,
      useOffset ? offsetSec : undefined,
      false,
    )
  ) {
    return true;
  }
  // Hybrid seek failed (some containers don't survive a post-input -ss). Retry with a
  // pure pre-input seek so the user at least gets the nearest-keyframe frame.
  if (useOffset) {
    return runFfmpegThumb(src, kind, dest, signal, offsetSec, true);
  }
  return false;
}

export type FrameFormat = "png" | "jpeg";

/** Extract one full-resolution frame at `offsetSec` and write it to `dest`.
 *  Uses the same hybrid seek strategy as generateThumb (coarse pre-input -ss +
 *  fine post-input -ss), falling back to a pure pre-input (keyframe-only) seek
 *  for containers where post-input seek yields zero frames. No scaling — the
 *  frame keeps the source resolution. */
export async function exportFrame(
  src: string,
  dest: string,
  offsetSec: number,
  format: FrameFormat,
  signal?: AbortSignal,
): Promise<boolean> {
  // Same offset guard as generateThumb: a non-finite or negative offset would
  // produce a bogus -ss argument, so refuse it instead of passing it to ffmpeg.
  if (!Number.isFinite(offsetSec) || offsetSec < 0) {
    log.warn(`frame export refused: invalid offset (${offsetSec})`);
    return false;
  }
  if (await runFfmpegFrameExport(src, dest, offsetSec, format, false, signal)) {
    return true;
  }
  return runFfmpegFrameExport(src, dest, offsetSec, format, true, signal);
}

async function runFfmpegFrameExport(
  src: string,
  dest: string,
  offsetSec: number,
  format: FrameFormat,
  keyframeOnly: boolean,
  signal: AbortSignal | undefined,
): Promise<boolean> {
  const args: string[] = [
    "-v",
    "error",
    "-y",
    "-threads",
    String(DECODE_FFMPEG_THREADS),
    ...LIBRARY_INPUT_ARGS,
  ];
  if (keyframeOnly) {
    args.push("-ss", offsetSec.toFixed(3), "-i", src);
  } else {
    const fastSeek = Math.max(0, offsetSec - THUMB_SEEK_MARGIN_SEC);
    const fineSeek = offsetSec - fastSeek;
    args.push("-ss", fastSeek.toFixed(3), "-i", src);
    if (fineSeek > 0.01) args.push("-ss", fineSeek.toFixed(3));
  }
  args.push("-frames:v", "1");
  if (format === "jpeg") args.push("-c:v", "mjpeg", "-q:v", "2");
  else args.push("-c:v", "png");
  args.push(dest);
  try {
    await execFileAsync(FFMPEG, args, { timeout: 60000, signal });
    // ffmpeg exits 0 even when the seek lands past EOF and zero frames are
    // written (no output file, or an empty one) — treat that as a failure and
    // don't leave a 0-byte file behind at the user-chosen destination.
    const st = await fsPromises.stat(dest).catch(() => null);
    if (!st || st.size === 0) {
      if (st) await fsPromises.unlink(dest).catch(() => {});
      log.warn(
        `ffmpeg frame export produced no output (offset=${offsetSec}, format=${format}, mode=${keyframeOnly ? "keyframe" : "hybrid"})`,
      );
      return false;
    }
    return true;
  } catch (err) {
    if (!signal?.aborted) {
      const stderr = withoutPaths(
        (err as { stderr?: string }).stderr ??
          (err as Error).message ??
          String(err),
        src,
        dest,
      );
      log.warn(
        `ffmpeg frame export failed (offset=${offsetSec}, format=${format}, mode=${keyframeOnly ? "keyframe" : "hybrid"}): ${stderr}`,
      );
    }
    return false;
  }
}

/**
 * ffmpeg's error text with the files it was given replaced by name. The input
 * names the media file, and an exported frame is named after it; the log must
 * not carry either, wherever they are saved.
 */
function withoutPaths(text: string, src: string, dest: string): string {
  return text.replaceAll(src, "<input>").replaceAll(dest, "<output>");
}

async function runFfmpegThumb(
  src: string,
  kind: Kind,
  dest: string,
  signal: AbortSignal | undefined,
  offsetSec: number | undefined,
  keyframeOnly: boolean,
  coverStreamIndex?: number,
  complexFilter = false,
): Promise<boolean> {
  const useOffset = typeof offsetSec === "number";
  // Write next to dest and rename on success, so a failed or empty run never
  // touches the thumbnail being shown, and a finished one replaces it whole.
  const output = path.join(path.dirname(dest), `${randomUUID()}.webp`);
  // scale BEFORE thumbnail: the thumbnail filter keeps its whole scoring
  // window (default 100 frames) in memory, so at full 4K that is ~1.2 GB per
  // process versus ~140 MB once the frames are already 480px. Its histogram
  // scoring picks the same frame either way.
  const vf =
    kind === "video" && !useOffset
      ? `scale='min(${THUMB_MAX},iw)':-2,thumbnail`
      : `scale='min(${THUMB_MAX},iw)':-2`;
  const args: string[] = [
    "-v",
    "error",
    "-y",
    "-threads",
    // A tiled HEIF/AVIF gets one decoder per tile (192 for a 48MP phone
    // photo), each with this many threads. A still decodes as fast with one.
    kind === "image" ? "1" : String(DECODE_FFMPEG_THREADS),
    ...LIBRARY_INPUT_ARGS,
  ];
  if (useOffset) {
    if (keyframeOnly) {
      // Pure pre-input seek: fast, always lands on a keyframe (no frame-accuracy retry).
      args.push("-ss", offsetSec.toFixed(3), "-i", src);
    } else {
      // Hybrid: coarse pre-input seek + fine post-input seek for frame accuracy.
      const fastSeek = Math.max(0, offsetSec - THUMB_SEEK_MARGIN_SEC);
      const fineSeek = offsetSec - fastSeek;
      args.push("-ss", fastSeek.toFixed(3), "-i", src);
      if (fineSeek > 0.01) args.push("-ss", fineSeek.toFixed(3));
    }
  } else {
    args.push("-i", src);
  }
  // Audio inputs carry an audio stream plus the attached picture, and ffmpeg's
  // default stream selection would pick the audio one. Map the picture by its
  // absolute ffprobe index — `0:v:0` would grab a real video stream in a file
  // that has both, yielding a frame of the movie instead of the jacket.
  if (kind === "audio" && coverStreamIndex != null) {
    args.push("-map", `0:${coverStreamIndex}`);
  }
  args.push(
    complexFilter ? "-filter_complex" : "-vf",
    vf,
    "-frames:v",
    "1",
    "-c:v",
    "libwebp",
    "-quality",
    "78",
    output,
  );
  try {
    await execFileAsync(FFMPEG, args, { timeout: 60000, signal });
    // FFmpeg can exit successfully without writing a frame (a seek past the
    // end, a stream with no decodable picture).
    const st = await fsPromises.stat(output).catch(() => null);
    if (!st || st.size === 0) {
      log.warn("ffmpeg thumbnail extraction produced no output");
      return false;
    }
    await fsPromises.rename(output, dest);
    return true;
  } catch (err) {
    // Surface ffmpeg's reason so the next failure isn't silent. Aborted runs are expected
    // (the caller cancelled), so don't shout about those.
    if (!signal?.aborted) {
      const stderr =
        (err as { stderr?: string }).stderr ??
        (err as Error).message ??
        String(err);
      // ffmpeg assembles a tiled HEIF/AVIF with a complex filtergraph of its
      // own and refuses a simple one (-vf) on that output, so the scale goes
      // into a complex one instead. Only then: with no input label it takes
      // the assembled image, but for any other file it would take the first
      // stream, where -vf takes the primary image.
      if (
        kind === "image" &&
        !complexFilter &&
        stderr.includes("complex filtergraph")
      ) {
        return runFfmpegThumb(
          src,
          kind,
          dest,
          signal,
          offsetSec,
          keyframeOnly,
          coverStreamIndex,
          true,
        );
      }
      log.warn(
        `ffmpeg thumb failed (offset=${offsetSec ?? "auto"}, mode=${keyframeOnly ? "keyframe" : "hybrid"}): ${withoutPaths(stderr, src, output)}`,
      );
    }
    return false;
  } finally {
    await fsPromises.unlink(output).catch(() => {});
  }
}

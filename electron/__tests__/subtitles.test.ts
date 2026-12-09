// The cues of an embedded subtitle track, read by the real FFmpeg.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FFMPEG } from "../core/ffmpeg-paths.js";
import type { Core } from "../core/index.js";
import { dashManifest, insertFile, newDb } from "../core/__tests__/helpers.js";
import { subtitleCues } from "../ipc/subtitles.js";

let tmp: string;
let core: Core;
let rootId: number;

/** A file row in the scan root whose stored probe lists one mov_text track. */
function subtitledRow(relPath: string): number {
  const { db } = core;
  const id = insertFile(db, rootId, {
    relPath,
    root: core.root,
    kind: "video",
  });
  const meta = {
    streams: [{ codec_type: "subtitle", codec_name: "mov_text" }],
  };
  db.prepare("UPDATE files SET meta = ? WHERE id = ?").run(
    JSON.stringify(meta),
    id,
  );
  return id;
}

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-subtitles-"));
  const root = path.join(tmp, "root");
  fs.mkdirSync(root);
  const srt = path.join(tmp, "cues.srt");
  fs.writeFileSync(srt, "1\n00:00:00,000 --> 00:00:00,500\nHello\n");
  const clip = path.join(tmp, "clip.mp4");
  execFileSync(FFMPEG, [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc=size=32x32:rate=10:duration=1",
    "-i",
    srt,
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-c:s",
    "mov_text",
    clip,
  ]);
  fs.copyFileSync(clip, path.join(root, "clip.mp4"));
  // A manifest in the scan root naming the clip outside it.
  fs.writeFileSync(
    path.join(root, "manifest.mp4"),
    dashManifest("../clip.mp4"),
  );
  const fresh = newDb();
  rootId = fresh.rootId;
  core = { db: fresh.db, root } as unknown as Core;
});

afterAll(() => {
  core?.db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("subtitleCues", () => {
  it("reads the cues of a file in the scan root", async () => {
    const cues = await subtitleCues(core, subtitledRow("clip.mp4"), 0, 0);
    expect(cues.map((c) => c.text)).toEqual(["Hello"]);
  });

  it("reads no cues from the clip a playlist manifest names", async () => {
    await expect(
      subtitleCues(core, subtitledRow("manifest.mp4"), 0, 0),
    ).rejects.toThrow();
  });
});

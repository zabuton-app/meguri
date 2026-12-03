// The pass that reads the main colors of pictures whose thumbnails were made
// before colors were read, or written again since (#697).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { backfillColors } from "../colorBackfill.js";
import type { DB } from "../db.js";
import { FFMPEG } from "../ffmpeg-paths.js";
import { setThumb } from "../queries/thumbs.js";
import type { Kind } from "../types.js";
import { insertFile, newDb } from "./helpers.js";

describe("backfillColors", () => {
  let db: DB;
  let rootId: number;
  let dir: string;

  beforeEach(() => {
    ({ db, rootId } = newDb());
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-color-backfill-"));
  });
  afterEach(() => {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** A file of `kind` whose thumbnail is one solid color. */
  function file(relPath: string, kind: Kind, color: string): number {
    const id = insertFile(db, rootId, { relPath, kind });
    const dest = path.join(dir, `${id}.webp`);
    execFileSync(FFMPEG, [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      `color=c=${color}:s=32x32`,
      "-frames:v",
      "1",
      "-c:v",
      "libwebp",
      dest,
    ]);
    setThumb(db, id, dest, "done");
    return id;
  }

  const colorsOf = (id: number) =>
    db.prepare("SELECT colors FROM files WHERE id = ?").pluck().get(id);

  it("reads the colors of images and videos, not audio covers", async () => {
    const image = file("a.jpg", "image", "0x1e50dc");
    const video = file("b.mp4", "video", "0xdc1e1e");
    const audio = file("c.mp3", "audio", "0x1e50dc");
    const progress: [number, number][] = [];

    expect(
      await backfillColors(db, { onProgress: (d, t) => progress.push([d, t]) }),
    ).toBe(2);

    expect(colorsOf(image)).toBe("blue");
    expect(colorsOf(video)).toBe("red");
    expect(colorsOf(audio)).toBeNull();
    expect(progress).toEqual([[2, 2]]);
  });

  it("reads a picture again once its thumbnail is written again", async () => {
    const id = file("a.jpg", "image", "0x1e50dc");
    await backfillColors(db);
    expect(colorsOf(id)).toBe("blue");
    // Nothing left to read.
    expect(await backfillColors(db)).toBe(0);

    const dest = db
      .prepare("SELECT thumb_path FROM files WHERE id = ?")
      .pluck()
      .get(id) as string;
    execFileSync(FFMPEG, [
      "-v",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      "color=c=0x28b43c:s=32x32",
      "-frames:v",
      "1",
      "-c:v",
      "libwebp",
      dest,
    ]);
    setThumb(db, id, dest, "done");
    expect(colorsOf(id)).toBeNull();

    expect(await backfillColors(db)).toBe(1);
    expect(colorsOf(id)).toBe("green");
  });

  it("leaves a thumbnail it cannot read for the next scan", async () => {
    const id = file("a.jpg", "image", "0x1e50dc");
    fs.writeFileSync(path.join(dir, `${id}.webp`), "not a picture");

    expect(await backfillColors(db)).toBe(0);
    expect(colorsOf(id)).toBeNull();
  });

  it("skips files without a finished thumbnail", async () => {
    const pending = insertFile(db, rootId, { relPath: "p.jpg", kind: "image" });
    const failed = insertFile(db, rootId, { relPath: "f.jpg", kind: "image" });
    setThumb(db, failed, null, "error");

    expect(await backfillColors(db)).toBe(0);
    expect(colorsOf(pending)).toBeNull();
    expect(colorsOf(failed)).toBeNull();
  });
});

// A photo's perceptual hash (#695): the dHash itself, taken with the bundled
// FFmpeg, and the pass that fills it in for every photo with a thumbnail.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DB } from "../db.js";
import { FFMPEG } from "../ffmpeg-paths.js";
import {
  backfillPerceptualHashes,
  dHashOfFile,
  dHashOfGray,
  PHASH_NONE,
} from "../perceptualHash.js";
import { hammingDistance, SIMILAR_MAX_DISTANCE } from "../similarImages.js";
import { insertFile, newDb } from "./helpers.js";

/** Writes one frame of an FFmpeg test source, scaled and encoded as `out`'s
 *  extension says. */
function picture(out: string, source: string, size: string): string {
  execFileSync(FFMPEG, [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    `${source}=size=640x480:rate=1`,
    "-vf",
    `scale=${size}`,
    "-frames:v",
    "1",
    out,
  ]);
  return out;
}

let dir: string;
let original: string;
let resized: string;
let other: string;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-phash-"));
  original = picture(path.join(dir, "original.png"), "testsrc2", "640:480");
  // The same picture, smaller and re-saved as a lossy format.
  resized = picture(path.join(dir, "resized.jpg"), "testsrc2", "200:150");
  other = picture(path.join(dir, "other.png"), "mandelbrot", "640:480");
});
afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("dHashOfGray", () => {
  it("sets a bit where a pixel is brighter than its right neighbour", () => {
    // Row 0 falls to the right all the way, row 7 only at its last pixel;
    // the rest rise.
    const pixels = new Uint8Array(72);
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 9; x++) pixels[y * 9 + x] = x * 10;
    }
    for (let x = 0; x < 9; x++) pixels[x] = 200 - x * 10;
    pixels[7 * 9 + 8] = 0;

    expect(dHashOfGray(pixels)).toBe("ff00000000000001");
  });

  it("refuses an image of another size", () => {
    expect(() => dHashOfGray(new Uint8Array(64))).toThrow();
  });
});

describe("dHashOfFile", () => {
  it("gives a resized, re-saved picture a hash within the threshold", async () => {
    const a = await dHashOfFile(original);
    const b = await dHashOfFile(resized);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(hammingDistance(a!, b!)).toBeLessThanOrEqual(SIMILAR_MAX_DISTANCE);
  });

  it("gives another picture a hash past the threshold", async () => {
    const a = await dHashOfFile(original);
    const b = await dHashOfFile(other);
    expect(hammingDistance(a!, b!)).toBeGreaterThan(SIMILAR_MAX_DISTANCE);
  });

  it("returns null for a file FFmpeg cannot read", async () => {
    const broken = path.join(dir, "broken.webp");
    fs.writeFileSync(broken, "not a picture");
    expect(await dHashOfFile(broken)).toBeNull();
  });
});

describe("backfillPerceptualHashes", () => {
  let db: DB;
  let rootId: number;

  beforeAll(() => {
    ({ db, rootId } = newDb());
  });
  afterAll(() => db.close());

  /** A row with its thumbnail in the given state. */
  function row(
    relPath: string,
    kind: "image" | "video",
    thumb: { status: string; path: string | null },
  ): number {
    const id = insertFile(db, rootId, { relPath, kind });
    db.prepare(
      "UPDATE files SET thumb_status = ?, thumb_path = ? WHERE id = ?",
    ).run(thumb.status, thumb.path, id);
    return id;
  }
  const phashOf = (id: number) =>
    db.prepare("SELECT phash FROM files WHERE id = ?").pluck().get(id) as
      string | null;

  it("hashes each photo whose thumbnail is done, once", async () => {
    const photo = row("a.png", "image", { status: "done", path: original });
    const failed = row("b.png", "image", { status: "error", path: null });
    const waiting = row("c.png", "image", { status: "pending", path: null });
    const video = row("d.mp4", "video", { status: "done", path: original });
    let total = 0;

    expect(
      await backfillPerceptualHashes(db, {
        onProgress: (_done, t) => (total = t),
      }),
    ).toBe(1);

    expect(phashOf(photo)).toBe(await dHashOfFile(original));
    // Nothing to hash, and not tried again until the file changes.
    expect(phashOf(failed)).toBe(PHASH_NONE);
    // Hashed by the scan that makes its thumbnail.
    expect(phashOf(waiting)).toBeNull();
    expect(phashOf(video)).toBeNull();
    expect(total).toBe(2);

    expect(await backfillPerceptualHashes(db, {})).toBe(0);
  });

  it("marks a photo whose thumbnail cannot be read", async () => {
    const id = row("e.png", "image", {
      status: "done",
      path: path.join(dir, "missing.webp"),
    });
    await backfillPerceptualHashes(db, {});
    expect(phashOf(id)).toBe(PHASH_NONE);
  });

  it("writes nothing once aborted", async () => {
    const id = row("f.png", "image", { status: "done", path: original });
    const controller = new AbortController();
    controller.abort();
    await backfillPerceptualHashes(db, { signal: controller.signal });
    expect(phashOf(id)).toBeNull();
  });
});

// A photo's perceptual hash (#695): a 64-bit dHash of its thumbnail, which
// stays the same, or nearly, when the photo is resized, re-saved in another
// format or quality, or lightly edited. The similar-images view groups photos
// by it (similarImages.ts).
//
// Taken from the thumbnail the scan already made rather than the original, so
// a 48MP photo costs no more than any other, and a share that dropped out does
// not matter. Every scan hashes the photos whose `files.phash` is still NULL:
// those it just made a thumbnail for, and those of a library scanned before
// the hash existed. As with EXIF (exifBackfill.ts), progress lives in the rows
// themselves, so a pass cut short resumes where it stopped.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { DB } from "./db.js";
import { pool } from "./concurrency.js";
import { FFMPEG } from "./ffmpeg-paths.js";
import { SCAN_POOL_WIDTH } from "./mediaConcurrency.js";
import { scopedLog } from "./logger.js";

const execFileAsync = promisify(execFile);
const log = scopedLog("phash");

/** One column more than the hash has bits per row: each bit compares two
 *  neighbours. */
const HASH_W = 9;
const HASH_H = 8;
const CHUNK = 512;

/** What `files.phash` holds for a photo whose hash could not be taken. */
export const PHASH_NONE = "";

/**
 * The dHash of a 9×8 grayscale image (one byte per pixel, row by row): bit set
 * where a pixel is brighter than its right neighbour, row by row from the most
 * significant bit. As 16 hex digits, so each 4-digit band is two rows.
 */
export function dHashOfGray(pixels: Uint8Array): string {
  if (pixels.length !== HASH_W * HASH_H) {
    throw new Error(`expected ${HASH_W * HASH_H} pixels, got ${pixels.length}`);
  }
  let hex = "";
  for (let y = 0; y < HASH_H; y++) {
    let byte = 0;
    for (let x = 0; x < HASH_W - 1; x++) {
      const at = y * HASH_W + x;
      byte = (byte << 1) | (pixels[at] > pixels[at + 1] ? 1 : 0);
    }
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

/** The dHash of an image file, or null when FFmpeg cannot read it. */
export async function dHashOfFile(
  file: string,
  signal?: AbortSignal,
): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync(
      FFMPEG,
      [
        "-v",
        "error",
        "-threads",
        "1",
        "-i",
        file,
        "-vf",
        // area: an average of each cell, so one stray pixel does not flip a bit.
        `scale=${HASH_W}:${HASH_H}:flags=area,format=gray`,
        "-frames:v",
        "1",
        "-f",
        "rawvideo",
        "pipe:1",
      ],
      { encoding: "buffer", timeout: 30000, signal },
    );
    return dHashOfGray(new Uint8Array(stdout));
  } catch (err) {
    if (!signal?.aborted) log.warn(`could not hash ${file}:`, err);
    return null;
  }
}

interface PendingRow {
  id: number;
  thumb_path: string | null;
}

/** Hashes the photos whose `files.phash` is NULL and whose thumbnail is done
 *  (or failed). Returns the number of photos written. */
export async function backfillPerceptualHashes(
  db: DB,
  opts: {
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
  },
): Promise<number> {
  const { signal, onProgress } = opts;
  // The WHERE of idx_files_phash_pending, and a thumbnail that is no longer
  // waiting to be made: one still pending is hashed by the scan that makes it.
  const PENDING =
    "phash IS NULL AND kind = 'image' AND deleted_at IS NULL AND thumb_status <> 'pending'";
  const total = db
    .prepare(`SELECT COUNT(*) FROM files WHERE ${PENDING}`)
    .pluck()
    .get() as number;
  if (total === 0) return 0;

  // Keyset paging, as backfillExif: each chunk commits, which an open cursor
  // on the same connection would refuse.
  const page = db.prepare(
    `SELECT id, thumb_path FROM files WHERE ${PENDING} AND id > ? ORDER BY id LIMIT ?`,
  );
  const write = db.prepare("UPDATE files SET phash = ? WHERE id = ?");
  const persist = db.transaction((hashed: { id: number; hash: string }[]) => {
    for (const { id, hash } of hashed) write.run(hash, id);
  });

  let lastId = 0;
  let done = 0;
  let written = 0;
  for (;;) {
    if (signal?.aborted) break;
    const rows = page.all(lastId, CHUNK) as PendingRow[];
    if (rows.length === 0) break;
    lastId = rows[rows.length - 1].id;
    const hashed: { id: number; hash: string }[] = [];
    await pool(
      rows,
      SCAN_POOL_WIDTH,
      async (row) => {
        // No thumbnail (its decode failed): nothing to hash, and nothing to
        // try again until the file changes, which clears the column.
        const hash = row.thumb_path
          ? await dHashOfFile(row.thumb_path, signal)
          : null;
        if (signal?.aborted) return;
        hashed.push({ id: row.id, hash: hash ?? PHASH_NONE });
      },
      signal,
    );
    persist(hashed);
    written += hashed.filter((h) => h.hash !== PHASH_NONE).length;
    done += rows.length;
    onProgress?.(done, total);
  }
  return written;
}

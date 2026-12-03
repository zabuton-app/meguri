// Reads the main colors (#697) of the pictures whose `files.colors` is still
// NULL: those thumbnailed before colors were read, those whose thumbnail was
// written again since (setThumb drops them), and those whose read failed.
// Every scan runs it after the thumbnails, so a new picture gets its colors
// here too, and an existing library is filled in once.
//
// Progress lives in the rows, as in exifBackfill.ts: a pass cut short resumes
// where it stopped, and a thumbnail that could not be read is tried again by
// the next scan.
import { COLORS_PENDING, type DB } from "./db.js";
import { readThumbColors } from "./colors.js";
import { pool } from "./concurrency.js";
import { SCAN_POOL_WIDTH } from "./mediaConcurrency.js";

const CHUNK = 512;

interface PendingRow {
  id: number;
  thumb_path: string;
}

/** Returns the number of pictures written. */
export async function backfillColors(
  db: DB,
  opts: {
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
  } = {},
): Promise<number> {
  const { signal, onProgress } = opts;
  const total = db
    .prepare(`SELECT COUNT(*) FROM files WHERE ${COLORS_PENDING}`)
    .pluck()
    .get() as number;
  if (total === 0) return 0;

  // Keyset paging, as backfillExif: each chunk commits.
  const page = db.prepare(
    `SELECT id, thumb_path FROM files WHERE ${COLORS_PENDING} AND id > ? ORDER BY id LIMIT ?`,
  );
  const write = db.prepare("UPDATE files SET colors = ? WHERE id = ?");
  const persist = db.transaction(
    (read: { row: PendingRow; colors: string }[]) => {
      for (const { row, colors } of read) write.run(colors, row.id);
    },
  );

  let lastId = 0;
  let done = 0;
  let written = 0;
  for (;;) {
    if (signal?.aborted) break;
    const rows = page.all(lastId, CHUNK) as PendingRow[];
    if (rows.length === 0) break;
    lastId = rows[rows.length - 1].id;
    const read: { row: PendingRow; colors: string }[] = [];
    await pool(
      rows,
      SCAN_POOL_WIDTH,
      async (row) => {
        const colors = await readThumbColors(row.thumb_path, signal);
        if (colors !== null) read.push({ row, colors });
      },
      signal,
    );
    // Reads cut short by an abort returned null and are not in `read`.
    persist(read);
    written += read.length;
    done += rows.length;
    onProgress?.(done, total);
  }
  return written;
}

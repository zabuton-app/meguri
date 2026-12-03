// "On this day": the files of one workspace captured in a range of seconds,
// and the oldest capture year, so a caller can ask for the same days of each
// earlier year in turn.
import type { DB } from "../db.js";
import type { FileRow } from "../types.js";
import { FILE_COLS, FILE_FROM } from "./files.js";

/**
 * The year of the oldest capture date, in local time; null when no file has
 * one. Deleted rows are counted too: a plain MIN is answered from the end of
 * idx_files_captured, and an older year only adds a range that finds nothing.
 */
export function oldestCaptureYear(db: DB): number | null {
  const ts = db.prepare("SELECT MIN(captured_at) FROM files").pluck().get() as
    number | null;
  return ts == null ? null : new Date(ts * 1000).getFullYear();
}

/**
 * Files captured between `from` and `to` (Unix seconds, both included), newest
 * first, at most `limit` of them, with how many there are in all. A range of
 * captured_at rather than its month and day, so idx_files_captured finds them.
 */
export function filesCapturedBetween(
  db: DB,
  from: number,
  to: number,
  limit: number,
): { total: number; files: FileRow[] } {
  const where = "WHERE f.deleted_at IS NULL AND f.captured_at BETWEEN ? AND ?";
  const total = db
    .prepare(`SELECT COUNT(*) FROM files f ${where}`)
    .pluck()
    .get(from, to) as number;
  if (total === 0) return { total, files: [] };
  const files = db
    .prepare(
      `SELECT ${FILE_COLS} ${FILE_FROM} ${where}
       ORDER BY f.captured_at DESC, f.id LIMIT ?`,
    )
    .all(from, to, limit) as FileRow[];
  return { total, files };
}

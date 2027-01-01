// An audio file's cover stored next to it (#962): for a file without an
// embedded cover, an image with the same base name in its folder, then the
// folder's `cover.*`, `folder.*` or `front.*`. Only the images the walk found
// are looked at, so no folder is read again and an image a scan exclusion
// leaves out is not used.
import path from "node:path";
import type { DB } from "./db.js";
import type { Discovered } from "./scan.js";

/** The image an audio file's thumbnail came from, stored on its row so a
 *  scan can tell when the image was added, changed or removed. */
export interface CoverSource {
  relPath: string;
  mtime: number;
  size: number;
}

/** The folder's own covers, in the order they are tried. */
const FOLDER_COVER_NAMES = ["cover", "folder", "front"];

/** When several images share a name, these extensions win, in this order,
 *  then the rest alphabetically, so the choice is always the same. */
const PREFERRED_EXTS = ["jpg", "jpeg", "png", "webp"];

function extRank(ext: string): number {
  const i = PREFERRED_EXTS.indexOf(ext);
  return i === -1 ? PREFERRED_EXTS.length : i;
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The walk lowercases `ext`. */
function preferred(a: Discovered, b: Discovered): number {
  return (
    extRank(a.ext) - extRank(b.ext) ||
    compare(a.ext, b.ext) ||
    // Names that differ only in case, on a case-sensitive file system.
    compare(a.relPath, b.relPath)
  );
}

/** A file's name without its extension, for comparing ignoring case. */
function stemKey(relPath: string): string {
  return path.parse(relPath).name.toLowerCase();
}

/**
 * Builds the lookup from what the walk found: for an audio file's relative
 * path, the image its cover is taken from when it embeds none, or null.
 */
export function sidecarCovers(
  discovered: readonly Discovered[],
): (audioRelPath: string) => Discovered | null {
  // Folder → base name (lowercased) → its images, best first.
  const byDir = new Map<string, Map<string, Discovered[]>>();
  for (const d of discovered) {
    if (d.kind !== "image") continue;
    const dir = path.dirname(d.relPath);
    let names = byDir.get(dir);
    if (!names) {
      names = new Map<string, Discovered[]>();
      byDir.set(dir, names);
    }
    const key = stemKey(d.relPath);
    const list = names.get(key);
    if (list) list.push(d);
    else names.set(key, [d]);
  }
  for (const names of byDir.values()) {
    for (const list of names.values()) list.sort(preferred);
  }
  return (audioRelPath) => {
    const names = byDir.get(path.dirname(audioRelPath));
    if (!names) return null;
    for (const key of [stemKey(audioRelPath), ...FOLDER_COVER_NAMES]) {
      const list = names.get(key);
      if (list) return list[0];
    }
    return null;
  };
}

/**
 * Sends back to the thumbnail pass the audio files whose cover would now come
 * from another image than the one stored, or from none: an image added,
 * changed or removed. Only files without an embedded cover are looked at (a
 * thumbnail with no source stored came from the file itself, which wins), and
 * a file whose image could not be read keeps its thumbnail as it is. Returns
 * how many were sent back.
 */
export function resetChangedSidecarCovers(
  db: DB,
  rootId: number,
  coverFor: (audioRelPath: string) => Discovered | null,
  unreadable: (relPath: string) => boolean,
): number {
  const rows = db
    .prepare(
      `SELECT id, rel_path, cover_rel_path, cover_mtime, cover_size FROM files
       WHERE root_id = ? AND kind = 'audio' AND deleted_at IS NULL
         AND thumb_status != 'pending'
         AND (cover_rel_path IS NOT NULL
              OR (thumb_status = 'done' AND thumb_path IS NULL))`,
    )
    .all(rootId) as {
    id: number;
    rel_path: string;
    cover_rel_path: string | null;
    cover_mtime: number | null;
    cover_size: number | null;
  }[];
  const changed: number[] = [];
  for (const r of rows) {
    if (r.cover_rel_path !== null && unreadable(r.cover_rel_path)) continue;
    const now = coverFor(r.rel_path);
    if (now && unreadable(now.relPath)) continue;
    const same = now
      ? now.relPath === r.cover_rel_path &&
        now.mtime === r.cover_mtime &&
        now.size === r.cover_size
      : r.cover_rel_path === null;
    if (!same) changed.push(r.id);
  }
  if (changed.length === 0) return 0;
  const reset = db.prepare(
    "UPDATE files SET thumb_status = 'pending' WHERE id = ?",
  );
  db.transaction(() => {
    for (const id of changed) reset.run(id);
  })();
  return changed.length;
}

export function setCoverSource(
  db: DB,
  fileId: number,
  cover: CoverSource | null,
): void {
  db.prepare(
    "UPDATE files SET cover_rel_path = ?, cover_mtime = ?, cover_size = ? WHERE id = ?",
  ).run(
    cover?.relPath ?? null,
    cover?.mtime ?? null,
    cover?.size ?? null,
    fileId,
  );
}

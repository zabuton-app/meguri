// Recursive scan: enumeration (walk), content_hash, incremental sync (move/rename tracking).
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { naturalNameKey } from "./nameKey.js";
import type { DB } from "./db.js";
import { nowUnix, pathMetaKey } from "./db.js";
import { copyMetaKey, migrateMetaKey } from "./queries.js";
import { pool } from "./concurrency.js";
import { isInsideRealRoot, realpathForRootCheck } from "./paths.js";
import type { Kind } from "./types.js";
import type { PathFilter } from "./scanExclusionFilter.js";

// Concurrency for parallelizing IO waits on network FS such as SMB.
// Kept modest because too high would hit the server's connection limit.
const SCAN_IO_CONCURRENCY = 8;
// Chunk tx size / interval for yielding to the event loop.
const DB_CHUNK = 500;
const YIELD_EVERY = 256;

/**
 * The rows a new file may have moved from: same content and size. Run once
 * per new file inside the sync's chunk transactions, on the main thread.
 *
 * Pinned to the content hash index. Workspace DBs are never ANALYZEd, and
 * without statistics SQLite takes idx_files_root for "root_id = ?" instead,
 * which narrows nothing (each workspace DB holds one root): every new file
 * then walked the whole table, so a first scan grew with the square of the
 * library and held the event loop for seconds at a time (#559).
 */
export const MOVE_CANDIDATES_SQL = `
  SELECT id, rel_path, kind, ext, deleted_at, 0 AS removed, scan_excluded_at IS NOT NULL AS hidden
  FROM files INDEXED BY idx_files_content_hash
  WHERE root_id = ? AND content_hash = ? AND size = ? AND excluded_at IS NULL`;

/** Return control to the event loop (keeps the UI responsive). */
function yieldToLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

// FFmpeg opens only the containers in LIBRARY_INPUT_ARGS (ffmpeg-paths.ts): an
// extension added here needs its demuxer there.
const VIDEO_EXTS = new Set([
  "mp4",
  "mkv",
  "webm",
  "mov",
  "avi",
  "m4v",
  "wmv",
  "flv",
  // Shared with TypeScript sources: walk() confirms it with looksLikeMpegTs().
  "ts",
]);
const IMAGE_EXTS = new Set([
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
  "bmp",
  "tiff",
  "avif",
  "heic",
  "heif",
]);

// Restricted to what Chromium decodes natively, so playback needs no transcode path
// and no new dependency. Extensions outside this set stay unlisted rather than being
// registered as something the player cannot open. No collision with VIDEO_EXTS: that
// set holds m4v, this one m4a.
const AUDIO_EXTS = new Set(["mp3", "m4a", "aac", "flac", "ogg", "opus", "wav"]);

export function kindForExt(ext: string): Kind | null {
  const e = ext.toLowerCase();
  if (VIDEO_EXTS.has(e)) return "video";
  if (IMAGE_EXTS.has(e)) return "image";
  if (AUDIO_EXTS.has(e)) return "audio";
  return null;
}

// MPEG transport stream packets start with this sync byte. The `ts` extension is
// shared with TypeScript sources, so the extension alone can't tell them apart.
const TS_SYNC_BYTE = 0x47;
const TS_PACKET = 188;
// M2TS (Blu-ray / AVCHD) prefixes each packet with a 4-byte timecode.
const M2TS_PACKET = 192;
const M2TS_PREFIX = 4;
// Packets inspected per candidate layout. Requiring the sync byte in several
// consecutive packets keeps a text file that happens to start with "G" out.
const TS_PROBE_PACKETS = 4;
const TS_MIN_PACKETS = 2;

/** `stride` is the full packet size including the `prefix` before the sync byte. */
function hasSyncRun(
  buf: Buffer,
  len: number,
  prefix: number,
  stride: number,
): boolean {
  // Only whole packets count: a trailing partial packet is ignored.
  const packets = Math.min(TS_PROBE_PACKETS, Math.floor(len / stride));
  if (packets < TS_MIN_PACKETS) return false;
  for (let i = 0; i < packets; i++) {
    if (buf[prefix + i * stride] !== TS_SYNC_BYTE) return false;
  }
  return true;
}

/**
 * Whether the file's head looks like an MPEG transport stream (plain 188-byte
 * packets, or the 192-byte M2TS layout). Streams whose first packet is not at
 * offset 0 are not recognized.
 *
 * A file that vanished counts as not a stream. Any other read error keeps the
 * extension's verdict (true): a transient failure on a network FS must not drop
 * an indexed recording, the same as for other extensions once stat succeeded.
 */
export async function looksLikeMpegTs(file: string): Promise<boolean> {
  const buf = Buffer.alloc(M2TS_PACKET * TS_PROBE_PACKETS);
  let len = 0;
  let fd: fsp.FileHandle;
  try {
    fd = await fsp.open(file, "r");
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== "ENOENT";
  }
  try {
    // Windows opens directories too; a folder named *.ts is not a stream.
    if ((await fd.stat()).isDirectory()) return false;
    // Network filesystems may return short reads; fill the probe window.
    while (len < buf.length) {
      const { bytesRead } = await fd.read(buf, len, buf.length - len, len);
      if (bytesRead === 0) break;
      len += bytesRead;
    }
  } catch {
    return true;
  } finally {
    await fd.close().catch(() => {});
  }
  return (
    hasSyncRun(buf, len, 0, TS_PACKET) ||
    hasSyncRun(buf, len, M2TS_PREFIX, M2TS_PACKET)
  );
}

// Dependency trees of code repositories: never media, and often huge. And the
// folders a file system keeps at a drive's root, which are usually not
// readable: listing them would warn about skipped folders after every scan of
// a dedicated drive (#314).
const SKIPPED_DIRS = new Set([
  "node_modules",
  "lost+found",
  "System Volume Information",
  "$RECYCLE.BIN",
]);

export interface Discovered {
  absPath: string;
  relPath: string;
  ext: string;
  kind: Kind;
  size: number;
  mtime: number;
  /** Filesystem creation time (birthtime), null where the FS doesn't provide it. */
  btime: number | null;
  inode: number;
}

function errorCode(err: unknown): string | undefined {
  return (err as NodeJS.ErrnoException | null)?.code;
}

/** The workspace's folder could not be read: an unplugged drive, a share that
 *  is down. Told apart so the user can be told (#313). */
export class ScanRootUnreadableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScanRootUnreadableError";
  }
}

/** No path in the message: the scan log may be shared. */
function rootUnreadableError(code: string | undefined): Error {
  return new ScanRootUnreadableError(
    `the scan root cannot be read (${code ?? "unknown"})`,
  );
}

/**
 * Whether the root is a mountpoint: on another device than its parent folder.
 * An unmounted one is a plain empty folder on its parent's device. Only the
 * two are compared, since a network share can get a new device id on every
 * mount. False for a file system's root ("/", "D:\\"), null when either
 * cannot be stat'ed.
 */
export async function isMountpoint(root: string): Promise<boolean | null> {
  const parent = path.dirname(root);
  if (parent === root) return false;
  try {
    const [r, p] = await Promise.all([fsp.stat(root), fsp.stat(parent)]);
    return r.dev !== p.dev;
  } catch {
    return null;
  }
}

/**
 * Throws a ScanRootUnreadableError unless the root can be opened. Opening it
 * (without listing it) answers "is it still there?" cheaply, even for a root
 * with many entries on a network share.
 */
export async function assertScanRootReadable(root: string): Promise<void> {
  try {
    await (await fsp.opendir(root)).close();
  } catch (err) {
    throw rootUnreadableError(errorCode(err));
  }
}

/**
 * A predicate for rows walk() could not reach: the path itself, or anything
 * under a directory, reported through onUnreadablePath. O(depth) per check, so
 * it stays cheap with many reported paths.
 */
export function unreadableMatcher(
  unreadablePaths: readonly string[],
): (relPath: string) => boolean {
  const paths = new Set(unreadablePaths);
  return (relPath) => {
    if (paths.size === 0) return false;
    for (let p = relPath; ;) {
      if (paths.has(p)) return true;
      const parent = path.dirname(p);
      if (parent === p || parent === ".") return false;
      p = parent;
    }
  };
}

/**
 * Recursively enumerate media files under the root. Hidden directories and
 * dependency directories (node_modules) are excluded, and `.ts` files are kept
 * only when their content is an MPEG transport stream.
 * Directory traversal (readdir) and file stat run in concurrent pools so that IO
 * waits don't stall even on network FS such as SMB (the main thread yields to the
 * event loop on each await, so it doesn't freeze).
 *
 * A root that cannot be read throws: an unplugged drive or a share that is down
 * must not look like an empty folder. A subdirectory or a file that exists but
 * cannot be read (permission denied, a share dropping mid-walk) is reported
 * through onUnreadablePath (relative to the root) and skipped; one that is gone
 * (ENOENT / ENOTDIR) is simply not found.
 *
 * `exclude` (the user's scan exclusions, #282) leaves a folder unread and a
 * file unlisted, so neither is hashed, indexed or reported as unreadable. It
 * is asked once per level of the tree, for everything found at that level.
 */
export async function walk(
  root: string,
  onProgress?: (count: number) => void,
  signal?: AbortSignal,
  onUnreadablePath?: (relPath: string) => void,
  exclude?: PathFilter | null,
): Promise<Discovered[]> {
  // What the rules leave out of what was found, keeping the rest in order.
  const withoutExcluded = async <T>(
    found: T[],
    fullOf: (item: T) => string,
    isDir: boolean,
  ): Promise<T[]> => {
    if (!exclude || found.length === 0) return found;
    const excluded = await exclude(
      found.map((item) => {
        const rel = path.relative(root, fullOf(item));
        return {
          relPath: path.sep === "/" ? rel : rel.split(path.sep).join("/"),
          isDir,
        };
      }),
    );
    return found.filter((_, i) => !excluded[i]);
  };
  const assertRootReadable = () => assertScanRootReadable(root);
  const reportUnreadable = async (full: string, code: string | undefined) => {
    if (code === "ENOENT" || code === "ENOTDIR") {
      // Gone, unless the whole root went away (an unmounted drive): check now,
      // while it is still away, rather than only at the end of the walk.
      await assertRootReadable();
      return;
    }
    onUnreadablePath?.(path.relative(root, full));
  };
  const out: Discovered[] = [];
  // The root as resolved for the path check, once the root has been read.
  let realRoot = "";
  // Directories pending traversal. Dequeued in BFS order, with discovered child directories appended.
  let level: string[] = [root];
  while (level.length) {
    if (signal?.aborted) break;
    let next: string[] = [];
    let statTargets: { full: string; ext: string; kind: Kind }[] = [];

    // readdir this level's directories concurrently.
    await pool(
      level,
      SCAN_IO_CONCURRENCY,
      async (dir) => {
        if (signal?.aborted) return;
        let entries: fs.Dirent[];
        try {
          // A folder is listed a level after its parent saw it was not a
          // link. Whatever on its path became a link since is followed by
          // readdir, so it is resolved and checked to be still inside the
          // root, and the path checked is the one listed.
          let listed = dir;
          if (dir !== root) {
            listed = await realpathForRootCheck(dir);
            if (!isInsideRealRoot(listed, realRoot)) return;
          }
          entries = await fsp.readdir(listed, { withFileTypes: true });
          if (dir === root) realRoot = await realpathForRootCheck(root);
        } catch (err) {
          const code = errorCode(err);
          if (dir === root) throw rootUnreadableError(code);
          await reportUnreadable(dir, code);
          return;
        }
        for (const ent of entries) {
          if (ent.isSymbolicLink()) continue;
          if (ent.name.startsWith(".")) continue; // exclude hidden
          const full = path.join(dir, ent.name);
          if (ent.isDirectory()) {
            if (SKIPPED_DIRS.has(ent.name)) continue;
            if (!signal?.aborted) next.push(full);
            continue;
          }
          if (!ent.isFile()) continue;
          const ext = path.extname(ent.name).replace(/^\./, "").toLowerCase();
          const kind = kindForExt(ext);
          if (!kind) continue;
          statTargets.push({ full, ext, kind });
        }
      },
      signal,
    );
    if (signal?.aborted) break;
    next = await withoutExcluded(next, (dir) => dir, true);
    statTargets = await withoutExcluded(statTargets, (t) => t.full, false);

    // stat the files found at this level concurrently.
    await pool(
      statTargets,
      SCAN_IO_CONCURRENCY,
      async (t) => {
        if (signal?.aborted) return;
        let st: fs.Stats;
        try {
          // lstat: a file replaced by a link since its folder was listed is
          // left out, as links are.
          st = await fsp.lstat(t.full);
        } catch (err) {
          await reportUnreadable(t.full, errorCode(err));
          return;
        }
        if (!st.isFile()) return;
        // Only the ambiguous extension pays for the extra read.
        if (t.ext === "ts" && !(await looksLikeMpegTs(t.full))) return;
        out.push({
          absPath: t.full,
          relPath: path.relative(root, t.full),
          ext: t.ext,
          kind: t.kind,
          size: st.size,
          mtime: Math.floor(st.mtimeMs / 1000),
          // Filesystems without birthtime report 0 (or the epoch) — store NULL.
          btime: st.birthtimeMs > 0 ? Math.floor(st.birthtimeMs / 1000) : null,
          inode: Number(st.ino),
        });
        // Total is unknown until the whole tree is traversed, so report the running count (indeterminate).
        if (out.length % 32 === 0) onProgress?.(out.length);
      },
      signal,
    );

    onProgress?.(out.length);
    level = next;
  }
  // A share or a removable drive can go away after the root was listed (its
  // entries then fail with ENOENT and would read as deleted); check the root
  // once more before anyone acts on this result.
  if (!signal?.aborted) await assertRootReadable();
  return out;
}

const SAMPLE = 1024 * 1024; // 1 MiB

/**
 * Fill buf from the file at position. A read can return fewer bytes than
 * asked (a network share in particular), so read on until it is full; the end
 * of the file before that means it shrank while it was read, which throws with
 * a code, so the scan skips the file and tries it again next time (#263).
 */
async function readFully(
  fd: fsp.FileHandle,
  buf: Buffer,
  position: number,
): Promise<void> {
  let filled = 0;
  while (filled < buf.length) {
    const { bytesRead } = await fd.read(
      buf,
      filled,
      buf.length - filled,
      position + filled,
    );
    if (bytesRead === 0) {
      throw Object.assign(new Error("the file shrank while it was read"), {
        code: "ESHRUNK",
      });
    }
    filled += bytesRead;
  }
}

/** The content_hash of every empty file (contentHash of size 0). */
const EMPTY_CONTENT_HASH = createHash("sha256")
  .update(Buffer.from(BigInt64Array.of(0n).buffer))
  .digest("hex");

/** Sampled content_hash (sha256 of size + the first/last 1MiB). */
export async function contentHash(file: string): Promise<string> {
  const h = createHash("sha256");
  const fd = await fsp.open(file, "r");
  try {
    const size = (await fd.stat()).size;
    h.update(Buffer.from(BigInt64Array.of(BigInt(size)).buffer));
    if (size <= SAMPLE * 2) {
      const buf = Buffer.alloc(size);
      await readFully(fd, buf, 0);
      h.update(buf);
    } else {
      const head = Buffer.alloc(SAMPLE);
      await readFully(fd, head, 0);
      h.update(head);
      const tail = Buffer.alloc(SAMPLE);
      await readFully(fd, tail, size - SAMPLE);
      h.update(tail);
    }
  } finally {
    await fd.close();
  }
  return h.digest("hex");
}

export interface ScanStats {
  inserted: number;
  updated: number;
  moved: number;
  deleted: number;
  unchanged: number;
  /** Folders and files left as they were because they could not be read
   *  (the walk could not list or stat them, or their content could not be
   *  hashed). Set by runScan; retried by the next scan. */
  skipped: number;
}

/** A file skipped by a scan because its content could not be read. */
export interface UnreadableFile {
  relPath: string;
  /** The fs error code, e.g. EACCES / EBUSY / ENOENT, or ESHRUNK when the
   *  file shrank while it was read. */
  code: string;
}

/** Stats for a scan that did nothing (aborted before starting, or failed). */
export function emptyScanStats(): ScanStats {
  return {
    inserted: 0,
    updated: 0,
    moved: 0,
    deleted: 0,
    unchanged: 0,
    skipped: 0,
  };
}

/**
 * Apply enumeration results to the DB. Returns the file ids of new/updated entries (which need thumbnails).
 *
 * Split into 3 stages to avoid freezing on SMB:
 *   1. Classify: determine existing rows by rel_path (lightweight SELECT only; yield every 256 entries).
 *   2. Concurrent hashing: precompute content_hash for new candidates in a concurrent pool (the main IO-parallelization win).
 *   3. DB apply: split discovered into chunks of DB_CHUNK, apply each chunk in a single transaction,
 *      and yield between chunks. Move detection uses values in the DB, so it doesn't depend on chunk order.
 *
 * ftsTargets are the file ids that need FTS re-sync (inserted/moved/updated). unchanged ones are excluded.
 * ftsMissing are unchanged rows that have no FTS row. A soft-deleted row loses
 * its FTS row when the file is removed from the index, or when the index is
 * re-synced or rebuilt meanwhile (resyncFtsForKeys / rebuildFtsAll skip deleted
 * rows); a scan aborted before its index phase leaves new rows without one.
 * When such a file is found unchanged, its FTS row needs rebuilding, but
 * unlike ftsTargets it is not auto-tagged again.
 * unreadablePaths are directories and files (relative to the root) that walk()
 * could not read: their rows (a file's own row, or every row under a directory)
 * are kept as they are instead of being soft-deleted, and are not taken over by
 * move detection.
 * unreadable lists the files whose content could not be read for hashing
 * (permission denied, locked by another process, gone since the walk). They
 * are left as they are for this scan and retried on the next one.
 * releasing are rows hidden by a scan exclusion that no rule covers any more:
 * they are synced like any other row, and a file found for one comes back
 * with the mark taken off. The rest keep it, so a scan cut short leaves them
 * hidden rather than missing; runScan takes it off once the scan is through.
 */
export async function syncFiles(
  db: DB,
  rootId: number,
  discovered: Discovered[],
  opts: {
    onHashProgress?: (done: number, total: number) => void;
    signal?: AbortSignal;
    unreadablePaths?: readonly string[];
    /** Hash every file, not only new and changed ones (a rebuild): a file whose
     *  content changed with its size and mtime kept is then caught too. */
    rehash?: boolean;
    releasing?: ReadonlySet<number>;
  } = {},
): Promise<{
  stats: ScanStats;
  needsThumb: number[];
  ftsTargets: number[];
  ftsMissing: number[];
  unreadable: UnreadableFile[];
}> {
  const {
    onHashProgress,
    signal,
    unreadablePaths = [],
    rehash = false,
    releasing = new Set<number>(),
  } = opts;
  // Removed from the index by hand, or hidden by a rule that still covers it.
  const isExcluded = (r: {
    id: number;
    removed: number;
    hidden: number;
  }): boolean => r.removed === 1 || (r.hidden === 1 && !releasing.has(r.id));
  const stats: ScanStats = {
    inserted: 0,
    updated: 0,
    moved: 0,
    deleted: 0,
    unchanged: 0,
    skipped: 0,
  };
  const needsThumb: number[] = [];
  const ftsTargets: number[] = [];
  const ftsMissing: number[] = [];
  const unreadable: UnreadableFile[] = [];
  // Read once to filter what is scanned; the apply step checks again for files
  // removed from the index meanwhile (#266).
  const excluded = new Set(
    (
      db
        .prepare(
          // Hidden by a scan exclusion too: the walk skips what one covers,
          // but a rule added while this scan ran has hidden rows since.
          `SELECT id, rel_path, excluded_at IS NOT NULL AS removed, scan_excluded_at IS NOT NULL AS hidden
           FROM files WHERE root_id = ? AND (excluded_at IS NOT NULL OR scan_excluded_at IS NOT NULL)`,
        )
        .all(rootId) as {
        id: number;
        rel_path: string;
        removed: number;
        hidden: number;
      }[]
    )
      .filter(isExcluded)
      .map((r) => r.rel_path),
  );
  const scannable = discovered.filter((d) => !excluded.has(d.relPath));
  const seen = new Set(scannable.map((d) => d.relPath));
  const now = nowUnix();

  // btime is refreshed here too so rows scanned before the column existed get
  // backfilled on the next scan without a content change. A row already up to
  // date is not rewritten: writing deleted_at maintains every partial index on
  // it, and on an unchanged library that is every row (#678).
  const touchUnchanged = db.prepare(
    `UPDATE files SET deleted_at = NULL, scan_excluded_at = NULL, abs_path = @absPath, inode = @inode, btime = @btime
     WHERE id = @id AND (deleted_at IS NOT NULL OR scan_excluded_at IS NOT NULL
       OR abs_path IS NOT @absPath OR inode IS NOT @inode OR btime IS NOT @btime)`,
  );
  // Recompute content_hash for changed files so meta_key stays anchored to the hash
  // (rather than dropping to the path fallback) and metadata keeps linking.
  // An audio file's stored probe output goes: it describes the old content,
  // and its derived tags are read from it (#468), so a probe that then fails
  // must not bring them back. Other files keep theirs (their embedded tracks
  // are read from it) until a probe replaces it. A photo's EXIF goes for the
  // same reason as an audio file's probe output (its camera tags are read
  // from it); NULL also leaves it to be read again if this probe cannot.
  // Its perceptual hash goes too, to be taken again from the new thumbnail.
  const updateChanged = db.prepare(
    "UPDATE files SET size = ?, mtime = ?, btime = ?, abs_path = ?, inode = ?, content_hash = ?, thumb_status = 'pending', meta = CASE WHEN kind = 'audio' THEN NULL ELSE meta END, exif = NULL, phash = NULL, deleted_at = NULL, scan_excluded_at = NULL WHERE id = ?",
  );
  // name_key goes with rel_path (see naturalNameKey in nameKey.ts).
  const moveStmt = db.prepare(
    "UPDATE files SET rel_path = ?, name_key = ?, abs_path = ?, inode = ?, mtime = ?, btime = ?, size = ?, deleted_at = NULL, scan_excluded_at = NULL WHERE id = ?",
  );
  const insertStmt = db.prepare(
    `INSERT INTO files (root_id, rel_path, name_key, abs_path, kind, ext, size, mtime, btime, inode, content_hash, thumb_status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
  );
  const moveCandidates = db.prepare(MOVE_CANDIDATES_SQL);
  // A move can change the extension, and with it the kind (the same MPEG-4 bytes
  // are video as .mp4 and audio as .m4a). The row would otherwise keep the old
  // kind forever, since later scans see it as unchanged.
  const reclassifyMoved = db.prepare(
    "UPDATE files SET kind = ?, ext = ?, thumb_path = NULL, thumb_status = 'pending', meta = NULL, exif = NULL, phash = NULL WHERE id = ?",
  );
  // A rebuild's re-hash gives a row that had none its first hash, without
  // treating the unchanged file as changed.
  const setHash = db.prepare("UPDATE files SET content_hash = ? WHERE id = ?");

  type Existing =
    | {
        id: number;
        kind: string;
        ext: string | null;
        size: number;
        mtime: number;
        content_hash: string | null;
        /** The key its metadata is stored under (META_KEY_EXPR). */
        meta_key: string;
        /** Has no files_fts row (see ftsMissing). */
        noFts: boolean;
      }
    | undefined;

  // --- 1. Classify (look up existing rows, keeping indices aligned with discovered) ---
  // One bulk SELECT + in-memory Map instead of a synchronous per-file SELECT
  // (N statements on the main thread added up on large roots). Same pattern as
  // the excluded-set fetch above.
  const existingByRelPath = new Map<string, NonNullable<Existing>>(
    (
      db
        .prepare(
          `SELECT id, rel_path, kind, ext, meta_key, size, mtime, content_hash,
                  NOT EXISTS (SELECT 1 FROM files_fts WHERE rowid = files.id) AS no_fts
             FROM files WHERE root_id = ?`,
        )
        .all(rootId) as {
        id: number;
        rel_path: string;
        kind: string;
        ext: string | null;
        meta_key: string;
        size: number;
        mtime: number;
        content_hash: string | null;
        no_fts: number;
      }[]
    ).map((r) => [
      r.rel_path,
      {
        id: r.id,
        kind: r.kind,
        ext: r.ext,
        size: r.size,
        mtime: r.mtime,
        content_hash: r.content_hash,
        meta_key: r.meta_key,
        noFts: r.no_fts === 1,
      },
    ]),
  );
  // hashIdx holds new files (move detection) plus changed files (content_hash
  // refresh); with rehash, every file.
  const existingOf: Existing[] = new Array<Existing>(scannable.length);
  const hashIdx: number[] = [];
  for (let i = 0; i < scannable.length; i++) {
    if (signal?.aborted) break;
    const existing = existingByRelPath.get(scannable[i].relPath);
    existingOf[i] = existing;
    if (
      !existing ||
      rehash ||
      existing.size !== scannable[i].size ||
      existing.mtime !== scannable[i].mtime
    ) {
      hashIdx.push(i);
    }
    if ((i + 1) % YIELD_EVERY === 0) await yieldToLoop();
  }

  // --- 2. Compute content_hash for new + changed candidates concurrently ---
  // On network FS (SMB) this reads 2 MiB per file, so report progress (determinate total).
  // A file that cannot be read is skipped instead of failing the whole scan:
  // a new one is not inserted and a changed one keeps its row as it is (its
  // path is still in `seen`, so it is not soft-deleted either).
  const hashOf = new Map<number, string>();
  const unreadableIdx = new Set<number>();
  const hashTotal = hashIdx.length;
  let hashed = 0;
  await pool(
    hashIdx,
    SCAN_IO_CONCURRENCY,
    async (idx) => {
      if (signal?.aborted) return;
      try {
        hashOf.set(idx, await contentHash(scannable[idx].absPath));
      } catch (error) {
        // Only fs errors mean "this file can't be read"; anything else is a
        // bug and should still fail the scan.
        const code = errorCode(error);
        if (typeof code !== "string") throw error;
        unreadableIdx.add(idx);
        unreadable.push({ relPath: scannable[idx].relPath, code });
      }
      hashed++;
      if (hashed % 8 === 0 || hashed === hashTotal)
        onHashProgress?.(hashed, hashTotal);
    },
    signal,
  );

  if (signal?.aborted)
    return { stats, needsThumb, ftsTargets, ftsMissing, unreadable };

  // Rows walk() could not reach were not seen, but may well still be there.
  const isUnreadable = unreadableMatcher(unreadablePaths);

  // --- 3. DB apply (chunked tx + yield between chunks) ---
  // A file can be removed from the index while this scan awaits (hashing, the
  // yields between chunks), after the excluded set above was read. Each chunk
  // re-reads it, so such a row is left removed instead of being restored (#266).
  // Looked up by primary key for the chunk's rows only: excluded rows pile up
  // until a rebuild, so reading all of them per chunk would grow with them.
  const excludedAmong = db.prepare(
    `SELECT id, excluded_at IS NOT NULL AS removed, scan_excluded_at IS NOT NULL AS hidden
       FROM files WHERE id IN (SELECT value FROM json_each(?)) AND (excluded_at IS NOT NULL OR scan_excluded_at IS NOT NULL)`,
  );
  const applyChunk = db.transaction((idxs: number[]) => {
    const ids = idxs.flatMap((i) => existingOf[i]?.id ?? []);
    const excludedNow = new Set(
      ids.length > 0
        ? (
            excludedAmong.all(JSON.stringify(ids)) as {
              id: number;
              removed: number;
              hidden: number;
            }[]
          )
            .filter(isExcluded)
            .map((r) => r.id)
        : [],
    );
    for (const i of idxs) {
      const d = scannable[i];
      const existing = existingOf[i];
      if (existing && excludedNow.has(existing.id)) continue;
      const sameStat =
        existing !== undefined &&
        existing.size === d.size &&
        existing.mtime === d.mtime;
      // Skipped when its content could not be read, unless only a rebuild's
      // re-hash failed: the file looks unchanged, so it is revived as such
      // rather than left soft-deleted by the reset.
      if (unreadableIdx.has(i) && !(rehash && sameStat)) continue;
      if (existing) {
        // A row without a hash keys its metadata by its path (the path
        // fallback). The update below can change that key: a hash appears, or
        // the path written differs from the stored one. Its metadata follows,
        // from the key the row derived before.
        const carryMeta = (newKey: string) => {
          if (existing.content_hash == null && existing.meta_key !== newKey) {
            migrateMetaKey(db, existing.meta_key, newKey);
          }
        };
        const newHash = hashOf.get(i);
        // On a re-hash, a different hash means changed content; a first hash
        // for a row without one does not.
        const unchanged =
          sameStat &&
          (newHash === undefined ||
            existing.content_hash == null ||
            newHash === existing.content_hash);
        if (unchanged) {
          if (newHash !== undefined && existing.content_hash == null) {
            carryMeta(newHash);
            setHash.run(newHash, existing.id);
          } else {
            carryMeta(pathMetaKey(d.absPath));
          }
          touchUnchanged.run({
            absPath: d.absPath,
            inode: d.inode,
            btime: d.btime,
            id: existing.id,
          });
          // The extension-to-kind mapping can change between versions; follow
          // it, as an inserted row would.
          if (existing.kind !== d.kind || existing.ext !== d.ext) {
            reclassifyMoved.run(d.kind, d.ext, existing.id);
            if (d.kind !== "audio") needsThumb.push(existing.id);
          }
          if (existing.noFts) ftsMissing.push(existing.id);
          stats.unchanged++;
        } else {
          // Changed content at the same path is the same file to the user
          // (tags or cover art edited, a recording that grew): its metadata
          // follows the new content (#263). Copied rather than moved from a
          // hash key, which another copy of the old content may still use.
          // Neither to nor from empty content: every empty file (truncated by
          // a failed sync, or not written yet) has the same hash, and it
          // would gather and hand out all their metadata.
          const newKey = newHash ?? pathMetaKey(d.absPath);
          carryMeta(newKey);
          if (
            existing.content_hash != null &&
            existing.content_hash !== EMPTY_CONTENT_HASH &&
            newKey !== EMPTY_CONTENT_HASH
          ) {
            copyMetaKey(db, existing.meta_key, newKey);
          }
          updateChanged.run(
            d.size,
            d.mtime,
            d.btime,
            d.absPath,
            d.inode,
            newHash ?? null,
            existing.id,
          );
          needsThumb.push(existing.id);
          ftsTargets.push(existing.id);
          stats.updated++;
        }
        continue;
      }
      // New or moved: look for move candidates using the precomputed content_hash.
      // hash can be missing if the file's hashing was skipped (e.g. aborted just
      // before this apply ran). Fall back to null — never bind undefined (which
      // better-sqlite3 rejects, rolling back the whole chunk tx) — and skip move
      // detection in that case (a null hash can't be matched to a candidate anyway;
      // the row inserts with content_hash NULL and uses the path fallback key).
      const hash = hashOf.get(i) ?? null;
      const cands =
        hash != null
          ? (moveCandidates.all(rootId, hash, d.size) as {
              id: number;
              rel_path: string;
              kind: string;
              ext: string | null;
              deleted_at: number | null;
              removed: number;
              hidden: number;
            }[])
          : [];
      // A candidate walk() could not reach is probably still in place: this
      // is a copy, not a move.
      const unseen = cands.filter(
        (c) =>
          !isExcluded(c) && !seen.has(c.rel_path) && !isUnreadable(c.rel_path),
      );
      // Only an unambiguous match is a move: with identical copies gone at
      // once, picking one would hand a file's id (which collections refer to)
      // to another copy, so the file is inserted instead (its metadata follows
      // through the shared content hash). A row that was still there before
      // this scan is the likelier source than one long gone, so when any live
      // row is unseen, only live rows count.
      const live = unseen.filter((c) => c.deleted_at == null);
      const choices = live.length > 0 ? live : unseen;
      const moved = choices.length === 1 ? choices[0] : undefined;
      if (moved) {
        moveStmt.run(
          d.relPath,
          naturalNameKey(d.relPath),
          d.absPath,
          d.inode,
          d.mtime,
          d.btime,
          d.size,
          moved.id,
        );
        // Re-derive kind/ext from the new name; a changed kind also invalidates
        // the old thumbnail (audio has none, video and image differ).
        if (moved.kind !== d.kind || moved.ext !== d.ext) {
          reclassifyMoved.run(d.kind, d.ext, moved.id);
          if (d.kind !== "audio") needsThumb.push(moved.id);
        }
        ftsTargets.push(moved.id);
        stats.moved++;
      } else {
        const info = insertStmt.run(
          rootId,
          d.relPath,
          naturalNameKey(d.relPath),
          d.absPath,
          d.kind,
          d.ext,
          d.size,
          d.mtime,
          d.btime,
          d.inode,
          hash,
          now,
        );
        const id = Number(info.lastInsertRowid);
        needsThumb.push(id);
        ftsTargets.push(id);
        stats.inserted++;
      }
    }
  });

  for (let start = 0; start < scannable.length; start += DB_CHUNK) {
    if (signal?.aborted) break;
    const idxs: number[] = [];
    for (let i = start; i < Math.min(start + DB_CHUNK, scannable.length); i++)
      idxs.push(i);
    applyChunk(idxs);
    await yieldToLoop();
  }

  if (signal?.aborted)
    return { stats, needsThumb, ftsTargets, ftsMissing, unreadable };

  // Soft-delete existing rows not seen this time (in a single transaction at the end).
  const softDelete = db.transaction(() => {
    const alive = db
      .prepare(
        "SELECT id, rel_path FROM files WHERE root_id = ? AND deleted_at IS NULL",
      )
      .all(rootId) as { id: number; rel_path: string }[];
    const del = db.prepare("UPDATE files SET deleted_at = ? WHERE id = ?");
    for (const row of alive) {
      if (!seen.has(row.rel_path) && !isUnreadable(row.rel_path)) {
        del.run(now, row.id);
        stats.deleted++;
      }
    }
  });
  softDelete();

  return { stats, needsThumb, ftsTargets, ftsMissing, unreadable };
}

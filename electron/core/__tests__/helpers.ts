// Shared helpers for core DB tests. Not a test file itself (no ".test" suffix).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDb, nowUnix, type DB } from "../db.js";
import { upsertScanRoot } from "../queries.js";
import { naturalNameKey } from "../nameKey.js";

export interface FileSeed {
  relPath: string;
  /** The workspace root abs_path is built under; "/fake/root" (newDb's) by default. */
  root?: string;
  kind?: "video" | "image" | "audio";
  ext?: string;
  size?: number;
  mtime?: number;
  btime?: number | null;
  contentHash?: string | null;
  capturedAt?: number | null;
  width?: number | null;
  height?: number | null;
  duration?: number | null;
  codec?: string | null;
}

/**
 * The metadata tables a workspace DB held itself before the shared library
 * (copied from CORE_DDL as it was then, with the columns backfillColumns added).
 * Emulates a legacy on-disk DB: once these exist in `main`, unqualified queries
 * reach them rather than the attached library.
 */
export const LEGACY_METADATA_DDL = `
CREATE TABLE main.tags (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, namespace TEXT NOT NULL DEFAULT '',
  UNIQUE (namespace, name)
);
CREATE TABLE main.file_meta (
  meta_key TEXT PRIMARY KEY,
  rating INTEGER NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5),
  favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
  last_accessed_at INTEGER,
  thumb_offset_sec REAL,
  resume_position REAL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE main.meta_tags (
  meta_key TEXT NOT NULL,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  source TEXT NOT NULL, score REAL,
  PRIMARY KEY (meta_key, tag_id, source)
);
CREATE TABLE main.play_history (
  id INTEGER PRIMARY KEY, meta_key TEXT NOT NULL,
  played_at INTEGER NOT NULL, position REAL, via TEXT NOT NULL CHECK (via IN ('browser','external'))
);
CREATE TABLE main.scene_bookmarks (
  id INTEGER PRIMARY KEY,
  meta_key TEXT NOT NULL,
  sec REAL NOT NULL CHECK (sec >= 0),
  created_at INTEGER NOT NULL
);
`;

/** Open an in-memory DB with a single scan root registered; returns the DB and its rootId. */
export function newDb(): { db: DB; rootId: number } {
  const db = openDb(":memory:", ":memory:");
  const rootId = upsertScanRoot(db, "/fake/root", "deadbeef");
  return { db, rootId };
}

/** A workspace in newSharedDbs: its connection, scan root id and root path. */
export interface SharedWorkspace {
  db: DB;
  rootId: number;
  root: string;
}

/**
 * `count` workspace databases on disk that share one library, as the app opens
 * them (openDb), with roots `/ws0`, `/ws1`, … Call `cleanup` to close them and
 * remove the directory.
 */
export function newSharedDbs(count: number): {
  dbs: SharedWorkspace[];
  libraryPath: string;
  cleanup: () => void;
} {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-shared-"));
  const libraryPath = path.join(dir, "library.sqlite");
  const dbs = Array.from({ length: count }, (_, i) => {
    const db = openDb(path.join(dir, `ws${i}.sqlite`), libraryPath);
    const root = `/ws${i}`;
    return { db, rootId: upsertScanRoot(db, root, `ws${i}`), root };
  });
  return {
    dbs,
    libraryPath,
    cleanup: () => {
      for (const { db } of dbs) db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Insert a file row directly (bypassing the filesystem-backed scan) and return its id. */
export function insertFile(db: DB, rootId: number, seed: FileSeed): number {
  const ext = seed.ext ?? seed.relPath.split(".").pop() ?? "mp4";
  const info = db
    .prepare(
      `INSERT INTO files
        (root_id, rel_path, name_key, abs_path, kind, ext, size, mtime, btime, content_hash,
         width, height, duration, codec, captured_at, thumb_status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    )
    .run(
      rootId,
      seed.relPath,
      naturalNameKey(seed.relPath),
      `${seed.root ?? "/fake/root"}/${seed.relPath}`,
      seed.kind ?? "video",
      ext,
      seed.size ?? 1000,
      seed.mtime ?? 1000,
      seed.btime ?? null,
      seed.contentHash ?? null,
      seed.width ?? null,
      seed.height ?? null,
      seed.duration ?? null,
      seed.codec ?? null,
      seed.capturedAt ?? null,
      nowUnix(),
    );
  return Number(info.lastInsertRowid);
}

/** Small deterministic PRNG (mulberry32), uniform in [0, 1). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A DASH manifest naming one media file, `url`, relative to the manifest.
 * Saved under a media extension, it is what FFmpeg must not open as a
 * playlist: its content would make FFmpeg read `url` in its place.
 */
export function dashManifest(url: string): string {
  return `<?xml version="1.0"?>
<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static" mediaPresentationDuration="PT1S" minBufferTime="PT1S" profiles="urn:mpeg:dash:profile:isoff-on-demand:2011">
<Period><AdaptationSet mimeType="video/mp4"><Representation id="1" bandwidth="1000"><BaseURL>${url}</BaseURL></Representation></AdaptationSet></Period>
</MPD>
`;
}

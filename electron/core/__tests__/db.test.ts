// Regression tests for db.ts: schema bootstrap + idempotent column backfills for
// DBs that pre-date a column added after release.
import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb, resyncFtsForIds, resyncFtsForKeys } from "../db.js";
import { LEGACY_METADATA_DDL } from "./helpers.js";

function tableColumns(db: Database.Database, table: string): string[] {
  return (
    db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
  ).map((r) => r.name);
}

describe("openDb / backfillColumns", () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-db-"));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("creates thumb_offset_sec on a fresh DB", () => {
    const db = openDb(":memory:", ":memory:");
    expect(tableColumns(db, "file_meta")).toContain("thumb_offset_sec");
    db.close();
  });

  it("adds thumb_offset_sec to a pre-existing DB that lacked the column", () => {
    const file = path.join(dir, "legacy.sqlite");
    // Hand-build a DB whose file_meta is the pre-column shape, then close.
    {
      const legacy = new Database(file);
      legacy.exec(`
        CREATE TABLE file_meta (
          meta_key TEXT PRIMARY KEY,
          rating INTEGER NOT NULL DEFAULT 0,
          favorite INTEGER NOT NULL DEFAULT 0,
          last_accessed_at INTEGER,
          updated_at INTEGER NOT NULL
        );
      `);
      expect(tableColumns(legacy, "file_meta")).not.toContain(
        "thumb_offset_sec",
      );
      legacy.close();
    }
    // Re-open through openDb; backfillColumns should ALTER the missing column in.
    const db = openDb(file, ":memory:");
    expect(tableColumns(db, "file_meta")).toContain("thumb_offset_sec");
    db.close();
  });

  it("is idempotent: opening the same DB twice does not throw on the second ALTER attempt", () => {
    const file = path.join(dir, "twice.sqlite");
    const a = openDb(file, ":memory:");
    a.close();
    // Second open must notice the column already exists and skip the ALTER.
    expect(() => {
      const b = openDb(file, ":memory:");
      b.close();
    }).not.toThrow();
  });
});

describe("migrateFilesTable", () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-kind-"));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function filesDdl(db: Database.Database): string {
    return (
      db
        .prepare(
          "SELECT sql FROM sqlite_master WHERE type='table' AND name='files'",
        )
        .get() as { sql: string }
    ).sql;
  }

  function indexNames(db: Database.Database): string[] {
    return (
      db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='files' AND name NOT LIKE 'sqlite_%' ORDER BY name",
        )
        .all() as { name: string }[]
    ).map((r) => r.name);
  }

  /** Build a DB with the current schema, then swap `files` back to the pre-audio
   *  shape (two-kind CHECK, no btime) and seed it, emulating a legacy on-disk DB. */
  function makeLegacyDb(file: string): void {
    const db = openDb(file, ":memory:");
    db.exec(LEGACY_METADATA_DDL);
    db.exec(`
      DROP TABLE files;
      CREATE TABLE files (
        id INTEGER PRIMARY KEY,
        root_id INTEGER NOT NULL REFERENCES scan_roots(id) ON DELETE CASCADE,
        rel_path TEXT NOT NULL, abs_path TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('video','image')),
        ext TEXT, size INTEGER, inode INTEGER, content_hash TEXT,
        width INTEGER, height INTEGER, duration REAL, codec TEXT, fps REAL, captured_at INTEGER,
        thumb_path TEXT, thumb_status TEXT NOT NULL DEFAULT 'pending'
          CHECK (thumb_status IN ('pending','done','error')),
        deleted_at INTEGER, excluded_at INTEGER, created_at INTEGER NOT NULL, meta TEXT,
        meta_key TEXT GENERATED ALWAYS AS
          (COALESCE(content_hash, 'p:' || root_id || ':' || rel_path)) VIRTUAL,
        UNIQUE (root_id, rel_path)
      );
      INSERT INTO scan_roots (id, path, path_hash, created_at) VALUES (1, '/r', 'h', 0);
      -- id 7 is deliberately not 1: the rebuild must carry ids across verbatim
      -- because files_fts is external-content keyed on rowid.
      INSERT INTO files (id, root_id, rel_path, abs_path, kind, content_hash, created_at)
        VALUES (7, 1, 'a.mp4', '/r/a.mp4', 'video', 'hash-a', 0),
               (9, 1, 'b.jpg', '/r/b.jpg', 'image', NULL, 0);
      -- meta_key-keyed user data: the Principle IV guarantee under a table rebuild.
      INSERT INTO file_meta (meta_key, rating, favorite, updated_at)
        VALUES ('hash-a', 4, 1, 0);
      INSERT INTO tags (id, name) VALUES (10, 'sunset');
      INSERT INTO meta_tags (meta_key, tag_id, source) VALUES ('hash-a', 10, 'manual');
      INSERT INTO play_history (meta_key, played_at, via) VALUES ('hash-a', 123, 'browser');
      -- Under the old root-scoped no-hash key: moved by the same rebuild.
      INSERT INTO file_meta (meta_key, rating, favorite, updated_at)
        VALUES ('p:1:b.jpg', 2, 0, 0);
    `);
    db.close();
  }

  it("widens the CHECK so a legacy DB accepts an audio row", () => {
    const file = path.join(dir, "legacy.sqlite");
    makeLegacyDb(file);
    const legacy = new Database(file);
    expect(filesDdl(legacy)).not.toContain("audio");
    legacy.close();

    const db = openDb(file, ":memory:");
    expect(filesDdl(db)).toContain("'audio'");
    expect(() =>
      db.exec(
        "INSERT INTO files (id, root_id, rel_path, abs_path, kind, created_at) VALUES (11, 1, 'c.mp3', '/r/c.mp3', 'audio', 0)",
      ),
    ).not.toThrow();
    db.close();
  });

  it("preserves ids, row count, and meta_key values across the rebuild", () => {
    const file = path.join(dir, "preserve.sqlite");
    makeLegacyDb(file);
    const db = openDb(file, ":memory:");
    const rows = db
      .prepare("SELECT id, rel_path, kind, meta_key FROM files ORDER BY id")
      .all();
    expect(rows).toEqual([
      { id: 7, rel_path: "a.mp4", kind: "video", meta_key: "hash-a" },
      { id: 9, rel_path: "b.jpg", kind: "image", meta_key: "p:/r/b.jpg" },
    ]);
    db.close();
  });

  it("restores the indexes that DROP TABLE removed, including the backfilled btime ones", () => {
    const file = path.join(dir, "indexes.sqlite");
    makeLegacyDb(file);
    const db = openDb(file, ":memory:");
    const names = indexNames(db);
    // The legacy table had no btime column at all; backfillColumns must re-add it
    // and its indexes after the rebuild.
    expect(tableColumns(db, "files")).toContain("btime");
    for (const idx of [
      "idx_files_root",
      "idx_files_kind",
      "idx_files_captured",
      "idx_files_content_hash",
      "idx_files_thumb_status",
      "idx_files_excluded",
      "idx_files_meta_key",
      "idx_files_alive",
      "idx_files_alive_rel_path",
      "idx_files_alive_captured",
      "idx_files_alive_hash",
      "idx_files_btime",
      "idx_files_alive_btime",
      "idx_files_alive_name_key",
    ]) {
      expect(names).toContain(idx);
    }
    db.close();
  });

  it("adds the exif column and its pending index to an older DB (#701)", () => {
    const file = path.join(dir, "exif.sqlite");
    makeLegacyDb(file);
    const db = openDb(file, ":memory:");
    expect(tableColumns(db, "files")).toContain("exif");
    expect(indexNames(db)).toContain("idx_files_exif_pending");
    db.close();
  });

  it("keeps meta_key-keyed user data attached across the rebuild", () => {
    const file = path.join(dir, "userdata.sqlite");
    makeLegacyDb(file);
    const db = openDb(file, ":memory:");
    const meta = db
      .prepare(
        "SELECT m.rating, m.favorite FROM files f JOIN file_meta m ON m.meta_key = f.meta_key WHERE f.id = 7",
      )
      .get();
    expect(meta).toEqual({ rating: 4, favorite: 1 });
    const tag = db
      .prepare(
        "SELECT t.name FROM files f JOIN meta_tags mt ON mt.meta_key = f.meta_key JOIN tags t ON t.id = mt.tag_id WHERE f.id = 7",
      )
      .get();
    expect(tag).toEqual({ name: "sunset" });
    const play = db
      .prepare(
        "SELECT h.played_at FROM files f JOIN play_history h ON h.meta_key = f.meta_key WHERE f.id = 7",
      )
      .get();
    expect(play).toEqual({ played_at: 123 });
    // The no-hash file's metadata follows it to the absolute-path key.
    const noHash = db
      .prepare(
        "SELECT f.meta_key, m.rating FROM files f JOIN file_meta m ON m.meta_key = f.meta_key WHERE f.id = 9",
      )
      .get();
    expect(noHash).toEqual({ meta_key: "p:/r/b.jpg", rating: 2 });
    db.close();
  });

  it("is idempotent: a second open neither throws nor rebuilds again", () => {
    const file = path.join(dir, "again.sqlite");
    makeLegacyDb(file);
    const a = openDb(file, ":memory:");
    a.exec(
      "INSERT INTO files (id, root_id, rel_path, abs_path, kind, created_at) VALUES (11, 1, 'c.mp3', '/r/c.mp3', 'audio', 0)",
    );
    a.close();

    let b!: Database.Database;
    expect(() => {
      b = openDb(file, ":memory:");
    }).not.toThrow();
    // The audio row inserted before the second open survives it: proof the rebuild
    // did not run a second time (a re-run would be harmless here, but a *repeated*
    // rebuild on every open would be a latent performance and risk problem).
    const n = b.prepare("SELECT count(*) AS n FROM files").get() as {
      n: number;
    };
    expect(n.n).toBe(3);
    b.close();
  });

  it("leaves a fresh DB alone (already has the widened CHECK)", () => {
    const db = openDb(":memory:", ":memory:");
    expect(filesDdl(db)).toContain("'audio'");
    db.close();
  });

  /** A DB that already accepts audio but derives the no-hash meta_key from
   *  root_id and rel_path, with metadata stored under those keys. */
  function makePathKeyLegacyDb(file: string): void {
    const db = openDb(file, ":memory:");
    db.exec(LEGACY_METADATA_DDL);
    const oldDdl = filesDdl(db).replace(
      "'p:' || abs_path",
      "'p:' || root_id || ':' || rel_path",
    );
    db.exec(`
      DROP TABLE files;
      ${oldDdl};
      INSERT INTO scan_roots (id, path, path_hash, created_at) VALUES (1, '/r', 'h', 0);
      INSERT INTO files (id, root_id, rel_path, abs_path, kind, content_hash, created_at)
        VALUES (3, 1, 'x.mp4', '/r/x.mp4', 'video', NULL, 0),
               (4, 1, 'y.mp4', '/r/y.mp4', 'video', 'hash-y', 0);
      INSERT INTO file_meta (meta_key, rating, favorite, updated_at)
        VALUES ('p:1:x.mp4', 5, 1, 0), ('hash-y', 2, 0, 0),
               -- No file maps to this key: it stays as it is.
               ('p:1:gone.mp4', 1, 0, 0);
      INSERT INTO tags (id, name) VALUES (20, 'trip');
      INSERT INTO meta_tags (meta_key, tag_id, source) VALUES ('p:1:x.mp4', 20, 'manual');
      INSERT INTO play_history (meta_key, played_at, via) VALUES ('p:1:x.mp4', 50, 'browser');
      INSERT INTO scene_bookmarks (meta_key, sec, created_at) VALUES ('p:1:x.mp4', 12, 0);
    `);
    db.close();
  }

  it("moves metadata under an old no-hash key to the absolute-path key", () => {
    const file = path.join(dir, "pathkey.sqlite");
    makePathKeyLegacyDb(file);
    const db = openDb(file, ":memory:");
    expect(filesDdl(db)).toContain("'p:' || abs_path");
    const keyOf = (id: number) =>
      (
        db.prepare("SELECT meta_key FROM files WHERE id = ?").get(id) as {
          meta_key: string;
        }
      ).meta_key;
    expect(keyOf(3)).toBe("p:/r/x.mp4");
    expect(keyOf(4)).toBe("hash-y");
    const keys = (table: string) =>
      (
        db.prepare(`SELECT meta_key FROM ${table} ORDER BY meta_key`).all() as {
          meta_key: string;
        }[]
      ).map((r) => r.meta_key);
    expect(keys("file_meta")).toEqual(["hash-y", "p:/r/x.mp4", "p:1:gone.mp4"]);
    expect(keys("meta_tags")).toEqual(["p:/r/x.mp4"]);
    expect(keys("play_history")).toEqual(["p:/r/x.mp4"]);
    expect(keys("scene_bookmarks")).toEqual(["p:/r/x.mp4"]);
    db.close();
  });

  it("does not rewrite the keys again on a second open", () => {
    const file = path.join(dir, "pathkey-again.sqlite");
    makePathKeyLegacyDb(file);
    openDb(file, ":memory:").close();
    const db = openDb(file, ":memory:");
    const rows = db
      .prepare("SELECT meta_key, rating FROM file_meta ORDER BY meta_key")
      .all();
    expect(rows).toEqual([
      { meta_key: "hash-y", rating: 2 },
      { meta_key: "p:/r/x.mp4", rating: 5 },
      { meta_key: "p:1:gone.mp4", rating: 1 },
    ]);
    db.close();
  });

  it("drops an old-key row that collides with one already under the new key", () => {
    const file = path.join(dir, "pathkey-collide.sqlite");
    makePathKeyLegacyDb(file);
    const legacy = new Database(file);
    legacy.exec(
      "INSERT INTO file_meta (meta_key, rating, favorite, updated_at) VALUES ('p:/r/x.mp4', 3, 0, 0)",
    );
    legacy.close();
    const db = openDb(file, ":memory:");
    expect(
      db
        .prepare(
          "SELECT meta_key, rating FROM file_meta WHERE meta_key LIKE 'p:%x.mp4'",
        )
        .all(),
    ).toEqual([{ meta_key: "p:/r/x.mp4", rating: 3 }]);
    db.close();
  });
});

describe("migrateFtsToTrigram", () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-fts-"));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function ftsDdl(db: Database.Database): string {
    return (
      db
        .prepare(
          "SELECT sql FROM sqlite_master WHERE type='table' AND name='files_fts'",
        )
        .get() as { sql: string }
    ).sql;
  }

  /** Build a DB with the current schema, then swap files_fts back to the
   *  pre-trigram (unicode61) shape and seed it, emulating a legacy on-disk DB. */
  function makeLegacyDb(file: string): void {
    const db = openDb(file, ":memory:");
    db.exec(LEGACY_METADATA_DDL);
    db.exec(
      "INSERT INTO scan_roots (id, path, path_hash, created_at) VALUES (1, '/r', 'h', 0)",
    );
    db.exec(`
      INSERT INTO files (id, root_id, rel_path, abs_path, kind, created_at)
        VALUES (1, 1, 'alive.mp4', '/r/alive.mp4', 'video', 0),
               (2, 1, 'gone.mp4', '/r/gone.mp4', 'video', 0);
      UPDATE files SET deleted_at = 100 WHERE id = 2;
      INSERT INTO tags (id, name) VALUES (10, 'sunset');
      -- Same tag attached via two sources: the rebuild must emit the name once.
      INSERT INTO meta_tags (meta_key, tag_id, source)
        VALUES ('p:/r/alive.mp4', 10, 'manual'), ('p:/r/alive.mp4', 10, 'plugin');
      DROP TABLE files_fts;
      CREATE VIRTUAL TABLE files_fts USING fts5(rel_path, tags_text);
      INSERT INTO files_fts (rowid, rel_path, tags_text)
        VALUES (1, 'alive.mp4', 'sunset sunset'), (2, 'gone.mp4', '');
    `);
    db.close();
  }

  it("rebuilds a legacy unicode61 files_fts as trigram and repopulates it", () => {
    const file = path.join(dir, "legacy.sqlite");
    makeLegacyDb(file);
    const db = openDb(file, ":memory:");
    expect(ftsDdl(db)).toContain("trigram");
    const rows = db
      .prepare(
        "SELECT rowid, rel_path, tags_text FROM files_fts ORDER BY rowid",
      )
      .all() as { rowid: number; rel_path: string; tags_text: string }[];
    // Live row kept with its rel_path; duplicate multi-source tag collapsed to one
    // name; the soft-deleted row is not re-added (deleteFromIndex invariant).
    expect(rows).toEqual([
      { rowid: 1, rel_path: "alive.mp4", tags_text: "sunset" },
    ]);
    db.close();
  });

  it("is idempotent: a second open leaves the rebuilt table untouched", () => {
    const file = path.join(dir, "again.sqlite");
    makeLegacyDb(file);
    const a = openDb(file, ":memory:");
    const before = a.prepare("SELECT count(*) AS n FROM files_fts").get() as {
      n: number;
    };
    a.close();
    const b = openDb(file, ":memory:");
    expect(ftsDdl(b)).toContain("trigram");
    const after = b.prepare("SELECT count(*) AS n FROM files_fts").get() as {
      n: number;
    };
    expect(after.n).toBe(before.n);
    b.close();
  });

  it("creates a fresh DB with the trigram tokenizer directly", () => {
    const db = openDb(":memory:", ":memory:");
    expect(ftsDdl(db)).toContain("trigram");
    db.close();
  });

  it("leaves generated tags out of the rebuilt index", () => {
    const file = path.join(dir, "qualified.sqlite");
    makeLegacyDb(file);
    const seed = new Database(file);
    seed.exec(`
      INSERT INTO tags (id, name, namespace) VALUES (11, '4k', 'res');
      INSERT INTO meta_tags (meta_key, tag_id, source)
        VALUES ('p:/r/alive.mp4', 11, 'auto-meta');
    `);
    seed.close();
    const db = openDb(file, ":memory:");
    const row = db
      .prepare("SELECT tags_text FROM files_fts WHERE rowid = 1")
      .get() as { tags_text: string };
    // Only the user's own tag; the namespaced one is reachable via `tag:`.
    expect(row.tags_text).toBe("sunset");
    db.close();
  });
});

describe("resyncFtsForKeys", () => {
  let db: ReturnType<typeof openDb>;
  beforeEach(() => {
    db = openDb(":memory:", ":memory:");
    db.exec(`
      INSERT INTO scan_roots (id, path, path_hash, created_at) VALUES (1, '/r', 'h', 0);
      INSERT INTO files (id, root_id, rel_path, abs_path, kind, created_at)
        VALUES (1, 1, 'a.mp4', '/r/a.mp4', 'video', 0),
               (2, 1, 'b.mp4', '/r/b.mp4', 'video', 0);
      INSERT INTO tags (id, name, namespace) VALUES (10, 'beach', ''), (11, '4k', 'res');
      INSERT INTO meta_tags (meta_key, tag_id, source)
        VALUES ('p:/r/a.mp4', 10, 'manual'), ('p:/r/b.mp4', 11, 'auto-meta');
      INSERT INTO files_fts (rowid, rel_path, tags_text)
        VALUES (1, 'a.mp4', 'stale'), (2, 'b.mp4', 'stale');
    `);
  });
  afterEach(() => db.close());

  function textOf(rowid: number): string {
    return (
      db
        .prepare("SELECT tags_text FROM files_fts WHERE rowid = ?")
        .get(rowid) as { tags_text: string }
    ).tags_text;
  }

  it("re-indexes only the files behind the given meta_keys", () => {
    resyncFtsForKeys(db, ["p:/r/a.mp4"]);
    expect(textOf(1)).toBe("beach");
    expect(textOf(2)).toBe("stale");
  });

  it("is a no-op for an empty key list, and clears generated-only rows", () => {
    resyncFtsForKeys(db, []);
    expect(textOf(2)).toBe("stale");
    resyncFtsForKeys(db, ["p:/r/a.mp4", "p:/r/b.mp4"]);
    // b.mp4 carries only a namespaced tag, which is not indexed.
    expect(textOf(2)).toBe("");
  });

  it("does not re-add a soft-deleted file", () => {
    db.exec("UPDATE files SET deleted_at = 100 WHERE id = 1");
    resyncFtsForKeys(db, ["p:/r/a.mp4"]);
    const n = (
      db
        .prepare("SELECT count(*) AS n FROM files_fts WHERE rowid = 1")
        .get() as { n: number }
    ).n;
    expect(n).toBe(0);
  });
});

describe("resyncFtsForIds", () => {
  let db: ReturnType<typeof openDb>;
  beforeEach(() => {
    db = openDb(":memory:", ":memory:");
    db.exec(`
      INSERT INTO scan_roots (id, path, path_hash, created_at) VALUES (1, '/r', 'h', 0);
      INSERT INTO files (id, root_id, rel_path, abs_path, kind, created_at)
        VALUES (1, 1, 'a.mp4', '/r/a.mp4', 'video', 0),
               (2, 1, 'b.mp4', '/r/b.mp4', 'video', 0),
               (3, 1, 'c.mp4', '/r/c.mp4', 'video', 0);
      INSERT INTO tags (id, name, namespace) VALUES (10, 'beach', ''), (11, '4k', 'res');
      INSERT INTO meta_tags (meta_key, tag_id, source)
        VALUES ('p:/r/a.mp4', 10, 'manual'), ('p:/r/a.mp4', 11, 'auto-meta');
      INSERT INTO files_fts (rowid, rel_path, tags_text)
        VALUES (1, 'old/a.mp4', 'stale'), (2, 'b.mp4', 'stale');
    `);
  });
  afterEach(() => db.close());

  function rowOf(
    rowid: number,
  ): { rel_path: string; tags_text: string } | undefined {
    return db
      .prepare("SELECT rel_path, tags_text FROM files_fts WHERE rowid = ?")
      .get(rowid) as { rel_path: string; tags_text: string } | undefined;
  }

  it("re-indexes only the given files, adding missing rows", () => {
    resyncFtsForIds(db, [1, 3]);
    // The user's own tag only; the namespaced one is left out as in syncFts.
    expect(rowOf(1)).toEqual({ rel_path: "a.mp4", tags_text: "beach" });
    expect(rowOf(2)).toEqual({ rel_path: "b.mp4", tags_text: "stale" });
    expect(rowOf(3)).toEqual({ rel_path: "c.mp4", tags_text: "" });
  });

  it("does not give a file removed from the index a row (#266)", () => {
    db.exec("UPDATE files SET excluded_at = 100 WHERE id = 3");
    resyncFtsForIds(db, [3]);
    expect(rowOf(3)).toBeUndefined();
  });

  it("drops the row of a soft-deleted file", () => {
    db.exec("UPDATE files SET deleted_at = 100 WHERE id = 1");
    resyncFtsForIds(db, [1]);
    expect(rowOf(1)).toBeUndefined();
  });

  it("is a no-op for an empty id list", () => {
    resyncFtsForIds(db, []);
    expect(rowOf(1)?.tags_text).toBe("stale");
  });
});

describe("files.name_key (#292)", () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-namekey-"));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const keys = (db: ReturnType<typeof openDb>) =>
    db.prepare("SELECT rel_path, name_key FROM files ORDER BY id").all();

  it("fills the key of every row on a DB from before it", () => {
    const file = path.join(dir, "old.sqlite");
    const seed = openDb(file, ":memory:");
    seed.exec(`
      INSERT INTO scan_roots (id, path, path_hash, created_at) VALUES (1, '/r', 'h', 0);
      INSERT INTO files (root_id, rel_path, abs_path, kind, created_at)
        VALUES (1, 'Ep10.mp4', '/r/Ep10.mp4', 'video', 0);
      UPDATE files SET name_key = NULL;
      DELETE FROM settings WHERE key = 'name_key_version';
    `);
    seed.close();

    const db = openDb(file, ":memory:");
    expect(keys(db)).toEqual([
      { rel_path: "Ep10.mp4", name_key: "ep1210.mp114" },
    ]);
    db.close();
  });

  it("fills a row an older app version inserted without one", () => {
    const file = path.join(dir, "mixed.sqlite");
    const seed = openDb(file, ":memory:");
    seed.exec(`
      INSERT INTO scan_roots (id, path, path_hash, created_at) VALUES (1, '/r', 'h', 0);
      INSERT INTO files (root_id, rel_path, abs_path, kind, created_at)
        VALUES (1, 'b2.mp4', '/r/b2.mp4', 'video', 0);
    `);
    seed.close();
    const db = openDb(file, ":memory:");
    expect(keys(db)).toEqual([{ rel_path: "b2.mp4", name_key: "b112.mp114" }]);
    db.close();
  });

  it("fixes a key an older app version left behind when it moved the file", () => {
    const file = path.join(dir, "moved.sqlite");
    const seed = openDb(file, ":memory:");
    seed.exec(`
      INSERT INTO scan_roots (id, path, path_hash, created_at) VALUES (1, '/r', 'h', 0);
      INSERT INTO files (root_id, rel_path, name_key, abs_path, kind, created_at)
        VALUES (1, 'new2.mp4', 'old1.mp114', '/r/new2.mp4', 'video', 0);
    `);
    seed.close();
    const db = openDb(file, ":memory:");
    expect(keys(db)).toEqual([
      { rel_path: "new2.mp4", name_key: "new112.mp114" },
    ]);
    db.close();
  });

  it("computes every key again when the key's definition changes", () => {
    const file = path.join(dir, "stale.sqlite");
    const seed = openDb(file, ":memory:");
    seed.exec(`
      INSERT INTO scan_roots (id, path, path_hash, created_at) VALUES (1, '/r', 'h', 0);
      INSERT INTO files (root_id, rel_path, name_key, abs_path, kind, created_at)
        VALUES (1, 'a1.mp4', 'stale', '/r/a1.mp4', 'video', 0);
      UPDATE settings SET value = '0' WHERE key = 'name_key_version';
    `);
    seed.close();
    const db = openDb(file, ":memory:");
    expect(keys(db)).toEqual([{ rel_path: "a1.mp4", name_key: "a111.mp114" }]);
    db.close();
  });
});

describe("files audio columns (#961)", () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-audiocols-"));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const columns = (db: ReturnType<typeof openDb>) =>
    db
      .prepare(
        "SELECT rel_path, sample_rate, bit_depth, channels, bit_rate FROM files ORDER BY id",
      )
      .all();
  const probe = (stream: object, format: object = {}) =>
    JSON.stringify({ streams: [stream], format });

  it("fills them from the stored probe output of a DB from before them", () => {
    const file = path.join(dir, "old.sqlite");
    const seed = openDb(file, ":memory:");
    const insert = seed.prepare(
      "INSERT INTO files (root_id, rel_path, abs_path, kind, created_at, meta) VALUES (1, ?, ?, ?, 0, ?)",
    );
    seed.exec(
      "INSERT INTO scan_roots (id, path, path_hash, created_at) VALUES (1, '/r', 'h', 0)",
    );
    insert.run(
      "a.flac",
      "/r/a.flac",
      "audio",
      probe(
        {
          codec_type: "audio",
          codec_name: "flac",
          sample_rate: "96000",
          sample_fmt: "s32",
          bits_per_raw_sample: "24",
          channels: 2,
        },
        { bit_rate: "2900000" },
      ),
    );
    // A video's soundtrack is not the file's: it keeps no audio values.
    insert.run(
      "b.mp4",
      "/r/b.mp4",
      "video",
      probe({
        codec_type: "audio",
        sample_rate: "48000",
        channels: 2,
        bit_rate: "128000",
      }),
    );
    insert.run("c.mp3", "/r/c.mp3", "audio", "not json");
    for (const column of ["sample_rate", "bit_depth", "channels", "bit_rate"])
      seed.exec(`ALTER TABLE files DROP COLUMN ${column}`);
    seed.exec("DELETE FROM settings WHERE key = 'audio_columns_filled'");
    seed.close();

    const db = openDb(file, ":memory:");
    expect(columns(db)).toEqual([
      {
        rel_path: "a.flac",
        sample_rate: 96000,
        bit_depth: 24,
        channels: 2,
        bit_rate: 2900000,
      },
      {
        rel_path: "b.mp4",
        sample_rate: null,
        bit_depth: null,
        channels: null,
        bit_rate: null,
      },
      {
        rel_path: "c.mp3",
        sample_rate: null,
        bit_depth: null,
        channels: null,
        bit_rate: null,
      },
    ]);
    db.close();
  });

  it("fills them once, not on every open", () => {
    const file = path.join(dir, "filled.sqlite");
    const seed = openDb(file, ":memory:");
    seed.exec(`
      INSERT INTO scan_roots (id, path, path_hash, created_at) VALUES (1, '/r', 'h', 0);
      INSERT INTO files (root_id, rel_path, abs_path, kind, created_at, meta)
        VALUES (1, 'a.wav', '/r/a.wav', 'audio', 0,
          '{"streams":[{"codec_type":"audio","sample_rate":"44100"}]}');
    `);
    seed.close();
    const db = openDb(file, ":memory:");
    expect(columns(db)).toMatchObject([{ sample_rate: null }]);
    db.close();
  });
});

// The scan pipeline end to end (#288): walk → sync → auto-tags → FTS →
// thumbnails, against a temporary folder and an in-memory database. ffmpeg is
// stubbed: what is checked here is how runScan wires the phases together, not
// the media tools (media.test.ts covers those).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Which thumbnails and probes fail, by file name: none unless a test says so.
const media = vi.hoisted(() => {
  const state: {
    failThumb: (src: string) => boolean;
    failProbe: (src: string) => boolean;
    /** Which files embed a cover picture (audio). */
    embedsCover: (src: string) => boolean;
    /** Every thumbnail made, by file names, in order. */
    thumbSources: { src: string; dest: string }[];
  } = {
    failThumb: () => false,
    failProbe: () => false,
    embedsCover: () => false,
    thumbSources: [],
  };
  return state;
});
vi.mock("../media.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../media.js")>()),
  extractMeta: (src: string) =>
    Promise.resolve(
      media.failProbe(src)
        ? {
            width: null,
            height: null,
            duration: null,
            codec: null,
            fps: null,
            capturedAt: null,
            raw: null,
            exif: null,
          }
        : {
            width: 640,
            height: 360,
            duration: 1,
            codec: "h264",
            fps: 30,
            // A .jpg stands for a photo with EXIF, a .png for one without.
            capturedAt: src.endsWith(".jpg") ? 1_563_687_300 : null,
            raw: {
              streams: media.embedsCover(src)
                ? [
                    { index: 0, codec_type: "audio" },
                    {
                      index: 1,
                      codec_type: "video",
                      disposition: { attached_pic: 1 },
                    },
                  ]
                : [],
            },
            exif: src.endsWith(".jpg")
              ? { make: "Canon", model: "Canon EOS R5" }
              : src.endsWith(".png")
                ? {}
                : null,
          },
    ),
  generateThumb: async (src: string, _kind: string, dest: string) => {
    media.thumbSources.push({
      src: path.basename(src),
      dest: path.basename(dest),
    });
    if (media.failThumb(src)) return false;
    await fsp.writeFile(dest, "webp");
    return true;
  },
}));

// Whether the root is a mountpoint now: a real one cannot be made here.
// `next` answers the following calls first (runScan asks before and after the
// walk).
const mount = vi.hoisted(() => {
  const state: { now: boolean | null; next: (boolean | null)[] } = {
    now: false,
    next: [],
  };
  return state;
});
vi.mock("../scan.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../scan.js")>()),
  isMountpoint: () =>
    Promise.resolve(mount.next.length > 0 ? mount.next.shift()! : mount.now),
}));

import { openDb, type DB } from "../db.js";
import type { Core } from "../index.js";
import {
  clearExcludedFiles,
  countMissingFiles,
  deleteFromIndex,
  scanRootWasMountpoint,
  upsertScanRoot,
} from "../queries.js";
import { fileTags } from "../tags.js";
import { runScan, type JobEvent } from "../jobs.js";
import { ScanRootUnreadableError } from "../scan.js";
import {
  AutoTagRuleDroppedError,
  AutoTagUnavailableError,
  deriveAutoTagsInProcess,
  type DeriveAutoTags,
} from "../autoTagDeriver.js";
import {
  applyScanExclusions,
  scanExclusionFilter,
} from "../scanExclusionFilter.js";
import { autoTagSettingsVersion } from "../autoTag.js";
import { defaultAutoTagConfig, defaultRules } from "../../../shared/autoTag.js";
import type { ExclusionPattern } from "../../../shared/scanExclusions.js";

describe("runScan", () => {
  let db: DB;
  let root: string;
  let thumbs: string;
  let rootId: number;
  let core: Core;
  let events: JobEvent[];

  beforeEach(async () => {
    media.failThumb = () => false;
    media.failProbe = () => false;
    media.embedsCover = () => false;
    media.thumbSources = [];
    mount.now = false;
    mount.next = [];
    db = openDb(":memory:", ":memory:");
    root = await fsp.mkdtemp(path.join(os.tmpdir(), "meguri-runscan-"));
    thumbs = await fsp.mkdtemp(path.join(os.tmpdir(), "meguri-runscan-th-"));
    rootId = upsertScanRoot(db, root, "deadbeef");
    core = { db, root, rootId, thumbsDir: () => thumbs } as unknown as Core;
    events = [];
  });
  afterEach(async () => {
    db.close();
    await fsp.chmod(root, 0o755).catch(() => {});
    await fsp.rm(root, { recursive: true, force: true });
    await fsp.rm(thumbs, { recursive: true, force: true });
  });

  const scan = (opts: Parameters<typeof runScan>[3] = {}) =>
    runScan(core, "job", (e) => events.push(e), opts);

  const rows = () =>
    db
      .prepare(
        "SELECT id, rel_path, deleted_at, thumb_status, width FROM files ORDER BY rel_path",
      )
      .all() as {
      id: number;
      rel_path: string;
      deleted_at: number | null;
      thumb_status: string;
      width: number | null;
    }[];
  const hasFts = (id: number) =>
    db.prepare("SELECT 1 FROM files_fts WHERE rowid = ?").get(id) !== undefined;
  const write = (rel: string, data: string) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), data);
  };

  it("indexes new files: rows, search entries, metadata and thumbnails", async () => {
    write("a.mp4", "AAAAAAAAAA");
    write("sub/b.jpg", "BBBBBBBBBB");

    const stats = await scan();

    expect(stats).toMatchObject({ inserted: 2, skipped: 0 });
    for (const r of rows()) {
      expect(r).toMatchObject({
        deleted_at: null,
        thumb_status: "done",
        width: 640,
      });
      expect(hasFts(r.id)).toBe(true);
      expect(fs.existsSync(path.join(thumbs, `${r.id}.webp`))).toBe(true);
    }
    const phases = new Set(
      events.flatMap((e) => (e.type === "progress" ? [e.phase] : [])),
    );
    for (const phase of ["walk", "hash", "index", "thumbnail"]) {
      expect(phases).toContain(phase);
    }
    expect(events.at(-1)).toMatchObject({ type: "done", stats });
  });

  it("indexes files in chunks, each keeping its search entry through the thumbnail pass", async () => {
    // One past a chunk of 256 (#276).
    for (let i = 0; i < 257; i++) write(`f${i}.mp4`, `content ${i}`);

    await scan();

    const all = rows();
    expect(all).toHaveLength(257);
    expect(db.prepare("SELECT count(*) FROM files_fts").pluck().get()).toBe(
      257,
    );
    const index = events.filter(
      (e) => e.type === "progress" && e.phase === "index",
    );
    expect(index.at(-1)).toMatchObject({ done: 257, total: 257 });
    // The thumbnail pass adds derived tags but leaves the entry as it was:
    // namespaced tags are not in tags_text.
    const { id } = all[0];
    expect(fileTags(db, id).some((t) => t.namespace === "res")).toBe(true);
    expect(
      db
        .prepare("SELECT rel_path, tags_text FROM files_fts WHERE rowid = ?")
        .get(id),
    ).toEqual({ rel_path: all[0].rel_path, tags_text: "" });
  });

  it("stores a photo's EXIF and capture time (#701)", async () => {
    write("photo.jpg", "JJJJJJJJJJ");
    write("plain.png", "PPPPPPPPPP");
    write("clip.mp4", "MMMMMMMMMM");

    await scan();

    const exifOf = (rel: string) =>
      db
        .prepare("SELECT exif, captured_at FROM files WHERE rel_path = ?")
        .get(rel) as { exif: string | null; captured_at: number | null };
    expect(exifOf("photo.jpg")).toEqual({
      exif: JSON.stringify({ make: "Canon", model: "Canon EOS R5" }),
      captured_at: 1_563_687_300,
    });
    expect(exifOf("plain.png").exif).toBe("{}");
    expect(exifOf("clip.mp4").exif).toBeNull();
  });

  it("reads the EXIF of photos scanned before it was supported (#701)", async () => {
    // A real file: the pass after the thumbnails reads it with ExifReader,
    // not through the mocked extractMeta.
    fs.copyFileSync(
      fileURLToPath(
        new URL("./fixtures/exif/dated-offset.jpg", import.meta.url),
      ),
      path.join(root, "old.jpg"),
    );
    await scan();
    // As a library from before #701 holds it.
    db.prepare("UPDATE files SET exif = NULL, captured_at = NULL").run();
    events = [];

    await scan();

    expect(
      db
        .prepare("SELECT exif IS NOT NULL AS read, captured_at FROM files")
        .get(),
    ).toEqual({ read: 1, captured_at: Date.UTC(2019, 6, 21, 5, 35, 0) / 1000 });
    expect(
      events.some((e) => e.type === "progress" && e.phase === "exif"),
    ).toBe(true);
  });

  it("follows a rename: same id, search entry under the new name", async () => {
    write("a.mp4", "AAAAAAAAAA");
    await scan();
    const [{ id }] = rows();
    fs.renameSync(path.join(root, "a.mp4"), path.join(root, "renamed.mp4"));

    const stats = await scan();

    expect(stats).toMatchObject({ moved: 1, inserted: 0, deleted: 0 });
    expect(rows()).toMatchObject([{ id, rel_path: "renamed.mp4" }]);
    // The name sort's key goes with the name (#292).
    expect(
      db.prepare("SELECT name_key FROM files WHERE id = ?").pluck().get(id),
    ).toBe("renamed.mp114");
    expect(
      db
        .prepare("SELECT rel_path FROM files_fts WHERE rowid = ?")
        .pluck()
        .get(id),
    ).toBe("renamed.mp4");
  });

  it("stops before touching the index when aborted during the walk", async () => {
    write("a.mp4", "AAAAAAAAAA");
    const ac = new AbortController();
    const stats = await runScan(
      core,
      "job",
      (e) => {
        events.push(e);
        if (e.type === "progress" && e.phase === "walk") ac.abort();
      },
      { signal: ac.signal },
    );

    expect(stats.inserted).toBe(0);
    expect(rows()).toEqual([]);
    expect(events.at(-1)).toMatchObject({ type: "done", aborted: true });
  });

  it("reports a broken toolchain when every thumbnail fails", async () => {
    write("a.mp4", "AAAAAAAAAA");
    media.failThumb = () => true;

    await expect(scan()).rejects.toThrow(/thumbnail extraction failed for all/);
    expect(rows()[0].thumb_status).toBe("error");
  });

  it("blames the folder, not ffmpeg, when it goes away during the thumbnails", async () => {
    write("a.mp4", "AAAAAAAAAA");
    // Unplugged mid-scan: every thumbnail fails, and the root is gone.
    media.failThumb = () => {
      fs.rmSync(root, { recursive: true, force: true });
      return true;
    };

    await expect(scan()).rejects.toBeInstanceOf(ScanRootUnreadableError);
  });

  it("does not report the toolchain when only some thumbnails fail", async () => {
    write("a.mp4", "AAAAAAAAAA");
    write("b.mp4", "BBBBBBBBBB");
    media.failThumb = (src) => src.endsWith("b.mp4");

    await scan();

    expect(rows().map((r) => r.thumb_status)).toEqual(["done", "error"]);
  });

  it("leaves thumbnails pending, without an error, when aborted before them", async () => {
    write("a.mp4", "AAAAAAAAAA");
    const ac = new AbortController();
    await runScan(
      core,
      "job",
      (e) => {
        events.push(e);
        if (e.type === "progress" && e.phase === "index") ac.abort();
      },
      { signal: ac.signal },
    );

    expect(rows()[0]).toMatchObject({
      deleted_at: null,
      thumb_status: "pending",
    });
    expect(events.at(-1)).toMatchObject({ type: "done", aborted: true });
  });

  it("tags what the scan added from the file names, when asked to", async () => {
    write("[Trip] harbor.mp4", "AAAAAAAAAA");
    const config = {
      ...defaultAutoTagConfig(),
      rules: defaultRules().map((r) => ({ ...r, enabled: r.id !== "paren" })),
    };

    await scan({
      autoTag: () => ({ config, version: autoTagSettingsVersion() }),
      deriveAutoTags: deriveAutoTagsInProcess,
    });

    const [r] = rows();
    expect(fileTags(db, r.id).map((t) => t.name)).toContain("Trip");
    expect(
      db
        .prepare("SELECT tags_text FROM files_fts WHERE rowid = ?")
        .pluck()
        .get(r.id),
    ).toContain("Trip");
  });

  it("fails without touching the index when the root cannot be read", async () => {
    write("a.mp4", "AAAAAAAAAA");
    await scan();
    const before = rows();
    await fsp.rm(root, { recursive: true });

    await expect(scan()).rejects.toThrow("the scan root cannot be read");
    await expect(scan({ rebuild: true })).rejects.toThrow(
      "the scan root cannot be read",
    );
    expect(rows()).toEqual(before);
  });

  describe("a root that was a mountpoint (#312)", () => {
    const scanMounted = async () => {
      mount.now = true;
      write("a.mp4", "AAAAAAAAAA");
      await scan();
      expect(scanRootWasMountpoint(db, rootId)).toBe(true);
    };
    // Unmounted: the bare mountpoint, an empty folder on its parent's device.
    const unmount = () => {
      fs.rmSync(path.join(root, "a.mp4"));
      mount.now = false;
    };

    it("fails without touching the index when nothing is mounted there", async () => {
      await scanMounted();
      const before = rows();
      unmount();

      await expect(scan()).rejects.toBeInstanceOf(ScanRootUnreadableError);
      await expect(scan({ rebuild: true })).rejects.toBeInstanceOf(
        ScanRootUnreadableError,
      );
      expect(rows()).toEqual(before);
      // Still known as a mountpoint, for the scan after.
      expect(scanRootWasMountpoint(db, rootId)).toBe(true);
    });

    it("scans files put in the folder once it is no longer mounted on", async () => {
      await scanMounted();
      unmount();
      write("b.mp4", "BBBBBBBBBB");

      expect(await scan()).toMatchObject({ inserted: 1, deleted: 1 });
      expect(scanRootWasMountpoint(db, rootId)).toBe(false);
    });

    it("fails also when the bare mountpoint holds other files", async () => {
      await scanMounted();
      const before = rows();
      unmount();
      // A desktop's hidden file, or a marker some put in a mountpoint.
      write(".directory", "[Desktop Entry]");
      write("NOT_MOUNTED", "");

      await expect(scan()).rejects.toBeInstanceOf(ScanRootUnreadableError);
      expect(rows()).toEqual(before);
    });

    it("fails when the drive is unmounted during the walk", async () => {
      await scanMounted();
      write("b.mp4", "BBBBBBBBBB");
      const before = rows();
      // Mounted when the walk starts, the bare mountpoint when it ends.
      mount.next = [true, false];

      await expect(scan()).rejects.toBeInstanceOf(ScanRootUnreadableError);
      expect(rows()).toEqual(before);
      expect(scanRootWasMountpoint(db, rootId)).toBe(true);
    });

    it("fails when the root cannot be told apart after the walk", async () => {
      await scanMounted();
      const before = rows();
      mount.next = [true, null];

      await expect(scan()).rejects.toBeInstanceOf(ScanRootUnreadableError);
      expect(rows()).toEqual(before);
    });

    it("blames the drive, not ffmpeg, when it is unmounted during the thumbnails", async () => {
      await scanMounted();
      write("b.mp4", "BBBBBBBBBB");
      // Mounted through the walk; the bare mountpoint by the thumbnails.
      mount.next = [true, true];
      mount.now = false;
      media.failThumb = () => true;

      await expect(scan()).rejects.toBeInstanceOf(ScanRootUnreadableError);
    });

    it("empties the list of a mounted drive that was emptied", async () => {
      await scanMounted();
      fs.rmSync(path.join(root, "a.mp4"));

      expect(await scan()).toMatchObject({ deleted: 1 });
    });

    it("empties the list of a plain folder that was emptied", async () => {
      write("a.mp4", "AAAAAAAAAA");
      await scan();
      fs.rmSync(path.join(root, "a.mp4"));

      expect(await scan()).toMatchObject({ deleted: 1 });
      expect(scanRootWasMountpoint(db, rootId)).toBe(false);
    });
  });

  it("drops a changed photo's EXIF, even when reading it again fails (#701)", async () => {
    write("a.jpg", "AAAAAAAAAA");
    write("b.mp4", "BBBBBBBBBB");
    await scan();
    expect(
      db
        .prepare("SELECT exif FROM files WHERE rel_path = 'a.jpg'")
        .pluck()
        .get(),
    ).not.toBeNull();
    media.failProbe = (src) => src.endsWith("a.jpg");
    try {
      write("a.jpg", "CCCCCCCCCCCCCCCC");
      write("b.mp4", "DDDDDDDDDDDDDDDD");
      await scan();
    } finally {
      media.failProbe = () => false;
    }
    // Not the old picture's: read again by the pass after the thumbnails,
    // which finds no EXIF in the new content.
    expect(
      db
        .prepare("SELECT exif FROM files WHERE rel_path = 'a.jpg'")
        .pluck()
        .get(),
    ).toBe("{}");
  });

  it("drops a changed file's stored probe output, even when probing it again fails (#468)", async () => {
    write("a.mp3", "AAAAAAAAAA");
    write("b.mp4", "BBBBBBBBBB");
    await scan();
    // What the old content said, which derived tags read.
    db.prepare("UPDATE files SET meta = ?").run(
      JSON.stringify({ format: { tags: { genre: "Old" } } }),
    );
    media.failProbe = (src) => src.endsWith("a.mp3");
    try {
      // b.mp4 changes too and probes fine, so the scan is not taken for one
      // where ffprobe cannot run at all.
      write("a.mp3", "CCCCCCCCCCCCCCCC");
      write("b.mp4", "DDDDDDDDDDDDDDDD");
      await scan();
    } finally {
      media.failProbe = () => false;
    }

    expect(
      db.prepare("SELECT meta FROM files WHERE rel_path = 'a.mp3'").get(),
    ).toEqual({ meta: null });
  });

  it("keeps a changed video's stored probe output when probing it again fails", async () => {
    write("a.mp4", "AAAAAAAAAA");
    write("b.mp4", "BBBBBBBBBB");
    await scan();
    // Its embedded tracks are read from it.
    const kept = JSON.stringify({ streams: [{ codec_type: "subtitle" }] });
    db.prepare("UPDATE files SET meta = ? WHERE rel_path = 'a.mp4'").run(kept);
    media.failProbe = (src) => src.endsWith("a.mp4");
    try {
      write("a.mp4", "CCCCCCCCCCCCCCCC");
      write("b.mp4", "DDDDDDDDDDDDDDDD");
      await scan();
    } finally {
      media.failProbe = () => false;
    }

    expect(
      db.prepare("SELECT meta FROM files WHERE rel_path = 'a.mp4'").get(),
    ).toEqual({ meta: kept });
  });

  it("keeps file ids and rebuilds search entries and thumbnails on a rebuild", async () => {
    write("a.mp4", "AAAAAAAAAA");
    write("b.mp4", "BBBBBBBBBB");
    await scan();
    const before = rows();
    // Marks that only a reset and a fresh pass would replace.
    db.prepare("UPDATE files SET width = 1").run();
    db.prepare("UPDATE files_fts SET rel_path = 'stale'").run();
    for (const r of before) {
      fs.writeFileSync(path.join(thumbs, `${r.id}.webp`), "stale");
    }

    const stats = await scan({ rebuild: true });

    expect(stats).toMatchObject({ inserted: 0, unchanged: 2 });
    const after = rows();
    expect(after.map((r) => r.id)).toEqual(before.map((r) => r.id));
    for (const r of after) {
      expect(r).toMatchObject({
        deleted_at: null,
        thumb_status: "done",
        width: 640,
      });
      expect(
        db
          .prepare("SELECT rel_path FROM files_fts WHERE rowid = ?")
          .pluck()
          .get(r.id),
      ).toBe(r.rel_path);
      expect(fs.readFileSync(path.join(thumbs, `${r.id}.webp`), "utf8")).toBe(
        "webp",
      );
    }
  });

  it("makes a file restored to the index searchable again", async () => {
    write("a.mp4", "AAAAAAAAAA");
    await scan();
    const [{ id }] = rows();
    deleteFromIndex(db, id);
    clearExcludedFiles(db, rootId);

    await scan();

    expect(rows()[0]).toMatchObject({ id, deleted_at: null });
    expect(hasFts(id)).toBe(true);
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "counts a file whose content cannot be read as skipped",
    async () => {
      write("a.mp4", "AAAAAAAAAA");
      write("b.mp4", "BBBBBBBBBB");
      await fsp.chmod(path.join(root, "b.mp4"), 0o000);

      const stats = await scan();

      expect(stats).toMatchObject({ inserted: 1, skipped: 1 });
      expect(events.at(-1)).toMatchObject({ type: "done", stats });
    },
  );

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "keeps the rows under a folder it cannot read out of deletion and thumbnails",
    async () => {
      write("open/a.mp4", "AAAAAAAAAA");
      write("locked/b.mp4", "BBBBBBBBBB");
      await scan();
      // Both thumbnailed; make b's pending again, as after an interrupted scan.
      db.prepare(
        "UPDATE files SET thumb_status = 'pending' WHERE rel_path = ?",
      ).run(path.join("locked", "b.mp4"));
      await fsp.chmod(path.join(root, "locked"), 0o000);
      try {
        // Counted, so the user can be told (#314).
        expect(await scan()).toMatchObject({ skipped: 1 });
        const b = rows().find(
          (r) => r.rel_path === path.join("locked", "b.mp4"),
        )!;
        expect(b).toMatchObject({ deleted_at: null, thumb_status: "pending" });

        // A rebuild leaves that row, its search entry and its thumbnail be.
        await scan({ rebuild: true });
        expect(rows().find((r) => r.id === b.id)).toMatchObject({
          deleted_at: null,
        });
        expect(hasFts(b.id)).toBe(true);
        expect(fs.existsSync(path.join(thumbs, `${b.id}.webp`))).toBe(true);
      } finally {
        await fsp.chmod(path.join(root, "locked"), 0o755);
      }
    },
  );

  describe("scan exclusions (#282)", () => {
    const WS = "ws-1";
    const regex = (value: string): ExclusionPattern => ({
      kind: "regex",
      value,
    });
    const withExclusions = (
      patterns: string[],
      folders: Record<string, string[]> = {},
      derive: DeriveAutoTags = deriveAutoTagsInProcess,
    ) => ({
      autoTag: () => ({
        config: { ...defaultAutoTagConfig(), applyOnScan: false },
        version: autoTagSettingsVersion(),
      }),
      deriveAutoTags: derive,
      workspaceId: WS,
      exclusions: () => ({ patterns: patterns.map(regex), folders }),
    });
    const rel = (p: string) => p.split("/").join(path.sep);
    const row = (p: string) =>
      db
        .prepare(
          "SELECT id, deleted_at, scan_excluded_at FROM files WHERE rel_path = ?",
        )
        .get(rel(p)) as
        | {
            id: number;
            deleted_at: number | null;
            scan_excluded_at: number | null;
          }
        | undefined;
    /** Whether the file is listed, and whether a rule hides it. */
    const state = (p: string) => {
      const r = row(p)!;
      return {
        id: r.id,
        listed: r.deleted_at === null,
        hidden: r.scan_excluded_at !== null,
      };
    };

    it("leaves out what a pattern or an excluded folder covers", async () => {
      write("keep/a.mp4", "AAAAAAAAAA");
      write("@eaDir/b.jpg", "BBBBBBBBBB");
      // Case-insensitive, and anywhere in the path.
      write("deep/@EADIR/c.jpg", "CCCCCCCCCC");
      write("d.tmp.mp4", "DDDDDDDDDD");
      write("renders/old/e.mp4", "EEEEEEEEEE");
      write("renders/older/f.mp4", "FFFFFFFFFF");

      await scan(
        withExclusions(["(^|/)@eaDir/", "\\.tmp\\.mp4$"], {
          [WS]: ["renders/old"],
        }),
      );

      expect(rows().map((r) => r.rel_path)).toEqual(
        ["keep/a.mp4", "renders/older/f.mp4"].map(rel),
      );
    });

    it("does not report what an excluded folder holds as unreadable", async () => {
      write("cache/a.mp4", "AAAAAAAAAA");
      await fsp.chmod(path.join(root, "cache"), 0o000);
      try {
        expect(await scan(withExclusions(["^cache/$"]))).toMatchObject({
          skipped: 0,
        });
      } finally {
        await fsp.chmod(path.join(root, "cache"), 0o755);
      }
    });

    it("hides files indexed before, out of Missing, and brings them back with their ids", async () => {
      write("old/a.mp4", "AAAAAAAAAA");
      write("b.mp4", "BBBBBBBBBB");
      await scan(withExclusions([]));
      const { id } = row("old/a.mp4")!;

      await scan(withExclusions(["^old/$"]));
      expect(state("old/a.mp4")).toEqual({ id, listed: false, hidden: true });
      expect(hasFts(id)).toBe(false);
      expect(countMissingFiles(db)).toBe(0);
      expect(row("b.mp4")).toMatchObject({ deleted_at: null });

      await scan(withExclusions([]));
      expect(state("old/a.mp4")).toEqual({ id, listed: true, hidden: false });
      expect(hasFts(id)).toBe(true);
    });

    it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
      "keeps a hidden file hidden while its folder cannot be read",
      async () => {
        write("old/a.mp4", "AAAAAAAAAA");
        await scan(withExclusions([]));
        await scan(withExclusions(["^old/$"]));
        await fsp.chmod(path.join(root, "old"), 0o000);
        try {
          await scan(withExclusions([]));
          expect(state("old/a.mp4").hidden).toBe(true);
          expect(countMissingFiles(db)).toBe(0);
        } finally {
          await fsp.chmod(path.join(root, "old"), 0o755);
        }
        await scan(withExclusions([]));
        expect(state("old/a.mp4")).toMatchObject({
          listed: true,
          hidden: false,
        });
      },
    );

    it("lists a hidden file that is gone by the time the rule is taken out as missing", async () => {
      write("old/a.mp4", "AAAAAAAAAA");
      await scan(withExclusions([]));
      await scan(withExclusions(["^old/$"]));
      fs.rmSync(path.join(root, "old"), { recursive: true });

      await scan(withExclusions([]));

      expect(state("old/a.mp4")).toMatchObject({
        listed: false,
        hidden: false,
      });
      expect(countMissingFiles(db)).toBe(1);
    });

    it("does not take a hidden file for the source of a move", async () => {
      write("old/a.mp4", "AAAAAAAAAA");
      await scan(withExclusions([]));
      const { id } = row("old/a.mp4")!;
      await scan(withExclusions(["^old/$"]));
      write("copy.mp4", "AAAAAAAAAA");

      await scan(withExclusions(["^old/$"]));

      expect(row("copy.mp4")!.id).not.toBe(id);
      expect(state("old/a.mp4")).toEqual({ id, listed: false, hidden: true });
    });

    it("keeps hidden files and their thumbnails through a rebuild", async () => {
      write("old/a.mp4", "AAAAAAAAAA");
      await scan(withExclusions([]));
      const { id } = row("old/a.mp4")!;
      await scan(withExclusions(["^old/$"]));

      await scan({ ...withExclusions(["^old/$"]), rebuild: true });

      expect(state("old/a.mp4")).toEqual({ id, listed: false, hidden: true });
      expect(fs.existsSync(path.join(thumbs, `${id}.webp`))).toBe(true);
      expect(countMissingFiles(db)).toBe(0);
    });

    it("leaves out a folder by its name, at any depth (#529)", async () => {
      write("work/Private/a.mp4", "AAAAAAAAAA");
      write("work/private-old/b.mp4", "BBBBBBBBBB");
      await scan({
        ...withExclusions([]),
        exclusions: () => ({
          patterns: [{ kind: "name", value: "private" }],
          folders: {},
        }),
      });
      expect(rows().map((r) => r.rel_path)).toEqual(
        ["work/private-old/b.mp4"].map(rel),
      );
    });

    it("hides what a rule covers without a scan, and lets nothing back", async () => {
      write("old/a.mp4", "AAAAAAAAAA");
      write("b.mp4", "BBBBBBBBBB");
      await scan(withExclusions([]));
      const filter = scanExclusionFilter(
        { patterns: [regex("^old/$")], folders: {} },
        WS,
        deriveAutoTagsInProcess,
      );

      expect(await applyScanExclusions(db, rootId, filter)).toBe(1);
      expect(state("old/a.mp4").hidden).toBe(true);
      // Taken out again, but not released: only a scan finds the file.
      expect(await applyScanExclusions(db, rootId, null)).toBe(0);
      expect(state("old/a.mp4").hidden).toBe(true);
    });

    it("keeps a file hidden when the scan that would bring it back is cut short", async () => {
      write("old/a.mp4", "AAAAAAAAAA");
      await scan(withExclusions([]));
      const { id } = row("old/a.mp4")!;
      await scan(withExclusions(["^old/$"]));
      // New, so the scan hashes it; it is stopped there.
      write("new.mp4", "NNNNNNNNNN");
      const ac = new AbortController();

      await runScan(
        core,
        "job",
        (e) => {
          if (e.type === "progress" && e.phase === "hash") ac.abort();
        },
        { ...withExclusions([]), signal: ac.signal },
      );

      // Not missing (where it could be purged), though it is there.
      expect(state("old/a.mp4")).toEqual({ id, listed: false, hidden: true });
      expect(countMissingFiles(db)).toBe(0);
      await scan(withExclusions([]));
      expect(state("old/a.mp4")).toEqual({ id, listed: true, hidden: false });
    });

    it("brings back a hidden file moved out of the excluded folder with its id", async () => {
      write("old/a.mp4", "AAAAAAAAAA");
      await scan(withExclusions([]));
      const { id } = row("old/a.mp4")!;
      await scan(withExclusions(["^old/$"]));
      fs.renameSync(path.join(root, "old", "a.mp4"), path.join(root, "a.mp4"));

      await scan(withExclusions([]));

      expect(state("a.mp4")).toEqual({ id, listed: true, hidden: false });
      expect(countMissingFiles(db)).toBe(0);
    });

    it("excludes what a pattern of lookaheads alone covers", async () => {
      write("a.mp4", "AAAAAAAAAA");
      write("b.jpg", "BBBBBBBBBB");

      await scan(withExclusions(["(?=.*\\.jpg$)"]));

      expect(rows().map((r) => r.rel_path)).toEqual(["a.mp4"]);
    });

    it("fails without touching the index when a pattern was given up on", async () => {
      write("a.mp4", "AAAAAAAAAA");
      await scan(withExclusions([]));
      const before = rows();
      write("b.mp4", "BBBBBBBBBB");

      await expect(
        scan(
          withExclusions(["^old/$"], {}, () =>
            Promise.reject(new AutoTagRuleDroppedError()),
          ),
        ),
      ).rejects.toThrow(AutoTagRuleDroppedError);
      expect(rows()).toEqual(before);
    });

    it("finishes the scan when a rule saved during it cannot be applied", async () => {
      write("a.mp4", "AAAAAAAAAA");
      let reads = 0;
      // The second read, once the files are synced, has a pattern the worker
      // cannot run.
      const opts = {
        ...withExclusions([], {}, (engine, names) =>
          engine.rules.some((r) => r.name === "^late$")
            ? Promise.reject(new AutoTagRuleDroppedError())
            : deriveAutoTagsInProcess(engine, names),
        ),
        exclusions: () => ({
          patterns: reads++ === 0 ? [] : [regex("^late$")],
          folders: {},
        }),
      };

      await expect(scan(opts)).resolves.toMatchObject({ inserted: 1 });
      expect(rows()[0]).toMatchObject({
        deleted_at: null,
        thumb_status: "done",
      });
    });

    it("leaves files removed from the index by hand as they are", async () => {
      write("old/a.mp4", "AAAAAAAAAA");
      await scan(withExclusions([]));
      deleteFromIndex(db, row("old/a.mp4")!.id);

      await scan(withExclusions(["^old/$"]));

      expect(row("old/a.mp4")).toMatchObject({ scan_excluded_at: null });
    });

    it("skips a pattern that does not compile and applies the others", async () => {
      write("a/x.mp4", "AAAAAAAAAA");
      write("b/y.mp4", "BBBBBBBBBB");

      await scan(withExclusions(["(", "^a/$"]));

      expect(rows().map((r) => r.rel_path)).toEqual([rel("b/y.mp4")]);
    });

    it("fails without touching the index when the patterns cannot be run", async () => {
      write("a.mp4", "AAAAAAAAAA");
      await scan(withExclusions([]));
      const before = rows();

      await expect(
        scan(
          withExclusions(["^old/$"], {}, () =>
            Promise.reject(new AutoTagUnavailableError("down")),
          ),
        ),
      ).rejects.toThrow(AutoTagUnavailableError);
      expect(rows()).toEqual(before);
    });
  });
  describe("the cover next to an audio file (#962)", () => {
    const cover = (rel: string) =>
      db
        .prepare(
          "SELECT id, thumb_path, thumb_status, cover_rel_path, cover_mtime, cover_size FROM files WHERE rel_path = ?",
        )
        .get(rel) as {
        id: number;
        thumb_path: string | null;
        thumb_status: string;
        cover_rel_path: string | null;
        cover_mtime: number | null;
        cover_size: number | null;
      };
    /** The sources of the thumbnails made for this audio file. */
    const madeFrom = (rel: string) =>
      media.thumbSources
        .filter((t) => t.dest === `${cover(rel).id}.webp`)
        .map((t) => t.src);
    const touch = (rel: string, secondsAgo: number) => {
      const t = Date.now() / 1000 - secondsAgo;
      fs.utimesSync(path.join(root, rel), t, t);
    };

    it("makes the thumbnail from the image with the same name, then the folder's cover", async () => {
      write("Track.mp3", "TTTTTTTTTT");
      write("track.JPG", "JJJJJJJJJJ");
      write("Other.mp3", "OOOOOOOOOO");
      write("folder.png", "FFFFFFFFFF");
      write("Cover.webp", "CCCCCCCCCC");

      await scan();

      expect(cover("Track.mp3")).toMatchObject({
        thumb_status: "done",
        cover_rel_path: "track.JPG",
        cover_size: 10,
      });
      expect(cover("Other.mp3")).toMatchObject({
        thumb_status: "done",
        cover_rel_path: "Cover.webp",
      });
      const { id, thumb_path } = cover("Other.mp3");
      expect(thumb_path).toBe(path.join(thumbs, `${id}.webp`));
      expect(fs.existsSync(thumb_path!)).toBe(true);
    });

    it("keeps the embedded cover first", async () => {
      write("a.mp3", "AAAAAAAAAA");
      write("cover.jpg", "CCCCCCCCCC");
      media.embedsCover = (src) => src.endsWith(".mp3");

      await scan();

      expect(cover("a.mp3")).toMatchObject({
        thumb_status: "done",
        cover_rel_path: null,
      });
      media.thumbSources = [];
      write("cover.jpg", "changed image");
      await scan();
      // The image changed, but the file's own cover still wins.
      expect(madeFrom("a.mp3")).toEqual([]);
    });

    it("does not look in the parent folder", async () => {
      write("album/a.mp3", "AAAAAAAAAA");
      write("cover.jpg", "CCCCCCCCCC");

      await scan();

      expect(cover(path.join("album", "a.mp3"))).toMatchObject({
        thumb_status: "done",
        thumb_path: null,
        cover_rel_path: null,
      });
    });

    it("picks up an image added later, as an existing library does", async () => {
      write("a.mp3", "AAAAAAAAAA");
      await scan();
      expect(cover("a.mp3")).toMatchObject({ thumb_path: null });

      write("cover.jpg", "CCCCCCCCCC");
      media.thumbSources = [];
      await scan();

      expect(cover("a.mp3")).toMatchObject({
        thumb_status: "done",
        cover_rel_path: "cover.jpg",
      });
      expect(cover("a.mp3").thumb_path).not.toBeNull();
      expect(madeFrom("a.mp3")).toEqual(["cover.jpg"]);
      expect(
        events.some(
          (e) => e.type === "thumbDone" && e.id === cover("a.mp3").id,
        ),
      ).toBe(true);
    });

    it("leaves the thumbnail alone while the image is unchanged", async () => {
      write("a.mp3", "AAAAAAAAAA");
      write("cover.jpg", "CCCCCCCCCC");
      await scan();
      media.thumbSources = [];

      await scan();

      expect(madeFrom("a.mp3")).toEqual([]);
      expect(cover("a.mp3")).toMatchObject({ cover_rel_path: "cover.jpg" });
    });

    it("makes the thumbnail again when the image changes, or a better match appears", async () => {
      write("a.mp3", "AAAAAAAAAA");
      write("cover.jpg", "CCCCCCCCCC");
      touch("cover.jpg", 100);
      await scan();
      const before = cover("a.mp3");

      write("cover.jpg", "a larger image");
      media.thumbSources = [];
      await scan();
      expect(madeFrom("a.mp3")).toEqual(["cover.jpg"]);
      expect(cover("a.mp3").cover_size).toBe(14);
      expect(cover("a.mp3").cover_mtime).not.toBe(before.cover_mtime);

      write("a.jpg", "AJAJAJAJAJ");
      media.thumbSources = [];
      await scan();
      expect(madeFrom("a.mp3")).toEqual(["a.jpg"]);
      expect(cover("a.mp3").cover_rel_path).toBe("a.jpg");
    });

    it("removes the thumbnail when the image is gone and nothing else matches", async () => {
      write("a.mp3", "AAAAAAAAAA");
      write("cover.jpg", "CCCCCCCCCC");
      await scan();
      const { thumb_path } = cover("a.mp3");

      fs.rmSync(path.join(root, "cover.jpg"));
      await scan();

      expect(cover("a.mp3")).toMatchObject({
        thumb_status: "done",
        thumb_path: null,
        cover_rel_path: null,
      });
      expect(fs.existsSync(thumb_path!)).toBe(false);
    });

    // chmod cannot lock a file on Windows, nor for root.
    it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
      "keeps the thumbnail when the image cannot be read",
      async () => {
        write("a.mp3", "AAAAAAAAAA");
        write("cover.jpg", "CCCCCCCCCC");
        touch("cover.jpg", 100);
        await scan();
        const before = cover("a.mp3");

        // Changed, so the scan reads it again, and finds it locked.
        write("cover.jpg", "a larger image");
        await fsp.chmod(path.join(root, "cover.jpg"), 0o000);
        media.thumbSources = [];
        try {
          await scan();
        } finally {
          await fsp.chmod(path.join(root, "cover.jpg"), 0o644);
        }

        expect(madeFrom("a.mp3")).toEqual([]);
        expect(cover("a.mp3")).toEqual(before);
      },
    );

    it("tries a failed image again once it changes", async () => {
      write("a.mp3", "AAAAAAAAAA");
      write("b.mp4", "BBBBBBBBBB");
      write("cover.jpg", "CCCCCCCCCC");
      touch("cover.jpg", 100);
      media.failThumb = (src) => src.endsWith("cover.jpg");
      await scan();
      expect(cover("a.mp3")).toMatchObject({
        thumb_status: "error",
        cover_rel_path: "cover.jpg",
      });
      media.thumbSources = [];
      await scan();
      expect(madeFrom("a.mp3")).toEqual([]);

      media.failThumb = () => false;
      write("cover.jpg", "a fixed image");
      await scan();
      expect(cover("a.mp3")).toMatchObject({ thumb_status: "done" });
      expect(cover("a.mp3").thumb_path).not.toBeNull();
    });

    it("makes the thumbnail again when only the image's date, or only its size, changes", async () => {
      write("a.mp3", "AAAAAAAAAA");
      write("cover.jpg", "CCCCCCCCCC");
      touch("cover.jpg", 100);
      await scan();

      write("cover.jpg", "DDDDDDDDDD");
      touch("cover.jpg", 50);
      media.thumbSources = [];
      await scan();
      expect(madeFrom("a.mp3")).toEqual(["cover.jpg"]);

      const { mtimeMs } = fs.statSync(path.join(root, "cover.jpg"));
      write("cover.jpg", "a larger image");
      fs.utimesSync(
        path.join(root, "cover.jpg"),
        mtimeMs / 1000,
        mtimeMs / 1000,
      );
      media.thumbSources = [];
      await scan();
      expect(madeFrom("a.mp3")).toEqual(["cover.jpg"]);
    });

    const wholeRow = (rel: string) =>
      db.prepare("SELECT * FROM files WHERE rel_path = ?").get(rel);

    it("changes nothing when the audio cannot be probed for a new cover, and tries again", async () => {
      write("a.mp3", "AAAAAAAAAA");
      write("cover.jpg", "CCCCCCCCCC");
      write("b.mp3", "BBBBBBBBBB");
      await scan();
      const before = wholeRow("a.mp3");
      expect(before).toMatchObject({ duration: 1, thumb_status: "done" });

      write("cover.jpg", "a larger image");
      media.failProbe = (src) => src.endsWith("a.mp3");
      await scan();
      expect(wholeRow("a.mp3")).toEqual(before);

      media.failProbe = () => false;
      media.thumbSources = [];
      await scan();
      expect(madeFrom("a.mp3")).toEqual(["cover.jpg"]);
      expect(cover("a.mp3").cover_size).toBe(14);
    });

    it("does not fail every scan over a track that stays unreadable", async () => {
      write("a.mp3", "AAAAAAAAAA");
      await scan();
      write("cover.jpg", "CCCCCCCCCC");
      media.failProbe = (src) => src.endsWith("a.mp3");
      await scan();
      // Only that track is left to do, which says nothing about ffmpeg.
      await expect(scan()).resolves.toBeDefined();
    });

    it("records an error when the audio itself changed and cannot be probed", async () => {
      write("a.mp3", "AAAAAAAAAA");
      write("cover.jpg", "CCCCCCCCCC");
      write("b.mp4", "BBBBBBBBBB");
      await scan();

      // The stored length is of the old content, so it must not stay.
      write("a.mp3", "another recording");
      write("c.mp4", "CCCCCCCCCC");
      media.failProbe = (src) => src.endsWith("a.mp3");
      await scan();
      expect(wholeRow("a.mp3")).toMatchObject({
        duration: null,
        thumb_status: "error",
      });
    });

    // As above: chmod cannot lock a file on Windows, nor for root.
    describe.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
      "when the image is locked as the thumbnail is made",
      () => {
        const lock = async (rel: string) => {
          await fsp.chmod(path.join(root, rel), 0o000);
          media.failThumb = (src) => src.endsWith(rel);
        };
        const unlock = async (rel: string) => {
          await fsp.chmod(path.join(root, rel), 0o644);
          media.failThumb = () => false;
          media.thumbSources = [];
        };

        it("reads a new track's metadata, and makes the thumbnail once it can", async () => {
          write("a.mp3", "AAAAAAAAAA");
          write("cover.jpg", "CCCCCCCCCC");
          await lock("cover.jpg");
          await scan();
          expect(wholeRow("a.mp3")).toMatchObject({
            duration: 1,
            thumb_status: "done",
            thumb_path: null,
            cover_rel_path: null,
          });

          await unlock("cover.jpg");
          await scan();
          expect(madeFrom("a.mp3")).toEqual(["cover.jpg"]);
          expect(cover("a.mp3").thumb_path).not.toBeNull();
        });

        it("does so for an image already in the library too", async () => {
          write("cover.jpg", "CCCCCCCCCC");
          await scan();
          write("a.mp3", "AAAAAAAAAA");
          await lock("cover.jpg");
          await scan();
          await unlock("cover.jpg");
          await scan();
          expect(madeFrom("a.mp3")).toEqual(["cover.jpg"]);
          expect(cover("a.mp3").thumb_path).not.toBeNull();
        });

        it("keeps the thumbnail of a track whose own content changed", async () => {
          write("a.mp3", "AAAAAAAAAA");
          write("cover.jpg", "CCCCCCCCCC");
          await scan();
          const before = cover("a.mp3");

          write("a.mp3", "a retagged track");
          write("cover.jpg", "a larger image");
          await lock("cover.jpg");
          await scan();
          expect(cover("a.mp3")).toEqual(before);
          expect(fs.existsSync(before.thumb_path!)).toBe(true);

          await unlock("cover.jpg");
          await scan();
          expect(madeFrom("a.mp3")).toEqual(["cover.jpg"]);
          expect(cover("a.mp3").cover_size).toBe(14);
        });

        it("keeps the thumbnail when the image is lost while it is made", async () => {
          write("a.mp3", "AAAAAAAAAA");
          write("cover.jpg", "CCCCCCCCCC");
          await scan();
          const before = cover("a.mp3");

          write("cover.jpg", "a larger image");
          // Locked only once ffmpeg has started on the track's thumbnail.
          media.failThumb = () => {
            if (media.thumbSources.at(-1)?.dest !== `${before.id}.webp`)
              return false;
            fs.chmodSync(path.join(root, "cover.jpg"), 0o000);
            return true;
          };
          media.thumbSources = [];
          await scan();
          expect(madeFrom("a.mp3")).toEqual(["cover.jpg"]);
          expect(cover("a.mp3")).toEqual(before);

          await unlock("cover.jpg");
          await scan();
          expect(madeFrom("a.mp3")).toEqual(["cover.jpg"]);
          expect(cover("a.mp3").cover_size).toBe(14);
        });

        it("still reports that every other thumbnail failed", async () => {
          write("cover.jpg", "CCCCCCCCCC");
          await scan();
          write("a.mp3", "AAAAAAAAAA");
          write("b.mp4", "BBBBBBBBBB");
          await lock("cover.jpg");
          media.failThumb = () => true;
          await expect(scan()).rejects.toThrow("all 1 attempted");
        });

        it("does not keep the cover a track no longer embeds", async () => {
          write("a.mp3", "AAAAAAAAAA");
          write("cover.jpg", "CCCCCCCCCC");
          media.embedsCover = (src) => src.endsWith(".mp3");
          await scan();

          write("a.mp3", "a track without its cover");
          media.embedsCover = () => false;
          await lock("cover.jpg");
          await scan();
          expect(cover("a.mp3")).toMatchObject({
            thumb_status: "done",
            thumb_path: null,
          });

          await unlock("cover.jpg");
          await scan();
          expect(madeFrom("a.mp3")).toEqual(["cover.jpg"]);
        });
      },
    );
  });
});

// Regression tests for cross-workspace merge pagination (k-way merge).
import { naturalNameKey } from "../nameKey.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Core } from "../index.js";
import type { DB } from "../db.js";
import {
  addBookmark,
  recordAccess,
  searchFiles,
  setFavorite,
  setRating,
} from "../queries.js";
import {
  filesByIdsWorkspaces,
  listHistoryWorkspaces,
  listExtensionsWorkspaces,
  listTagsWorkspaces,
  randomCollection,
  randomWorkspaces,
  searchCollection,
  searchWorkspaces,
  type CoreTarget,
  type FileRef,
} from "../crossWorkspace.js";
import { addFileTag, addManualTag, upsertTag } from "../tags.js";
import { MAX_TAG_LIST } from "../../../shared/tags.js";
import type {
  FileRow,
  HistoryQuery,
  SearchCursor,
  SearchQuery,
  SearchResult,
} from "../types.js";
import { insertFile, newDb, newSharedDbs, seeded } from "./helpers.js";

function coreTarget(id: string, db: DB): CoreTarget {
  return { id, core: { db } as Core };
}

/** Offset carried by a next cursor (object = keyset cursor, number = legacy). */
function cursorOffset(c: SearchResult["nextCursor"]): number | null {
  if (c == null) return null;
  return typeof c === "number" ? c : c.offset;
}

/** Reference implementation of the pre-k-way-merge strategy for equivalence checks. */
function searchWorkspacesNaive(
  cores: CoreTarget[],
  query: SearchQuery,
): SearchResult {
  const limit = Math.max(1, query.limit ?? 100);
  const c = query.cursor;
  const offset = Math.max(0, (typeof c === "object" ? c.offset : c) ?? 0);
  const perWs = offset + limit + 1;
  const all: FileRow[] = [];
  for (const { id, core } of cores) {
    const res = searchFiles(
      core.db,
      { ...query, cursor: 0, limit: perWs },
      undefined,
      { uncapped: true },
    );
    for (const it of res.items) it.workspaceId = id;
    all.push(...res.items);
  }
  all.sort(comparatorFor(query.sort, query.sortDir));
  const page = all.slice(offset, offset + limit);
  const nextCursor = all.length > offset + limit ? offset + limit : null;
  return { items: page, nextCursor };
}

function comparatorFor(
  sort?: string,
  dir?: string,
): (a: FileRow, b: FileRow) => number {
  const direction = sortDir(sort, dir);
  switch (sort) {
    case "rating":
      return (a, b) => cmpNum(a.rating, b.rating, direction) || tiebreak(a, b);
    case "name":
      return (a, b) =>
        cmpStr(
          naturalNameKey(a.relPath),
          naturalNameKey(b.relPath),
          direction,
        ) || tiebreak(a, b);
    default:
      return (a, b) =>
        cmpStr(a.workspaceId, b.workspaceId) || cmpNum(a.id, b.id, direction);
  }
}

function tiebreak(a: FileRow, b: FileRow): number {
  return cmpStr(a.workspaceId, b.workspaceId) || a.id - b.id;
}

function sortDir(sort?: string, dir?: string): "asc" | "desc" {
  if (dir === "asc" || dir === "desc") return dir;
  return sort === "rating" ? "desc" : "asc";
}

function cmpNum(a: number, b: number, dir: "asc" | "desc"): number {
  return dir === "asc" ? a - b : b - a;
}

function cmpStr(a: string, b: string, dir: "asc" | "desc" = "asc"): number {
  const result = a < b ? -1 : a > b ? 1 : 0;
  return dir === "asc" ? result : -result;
}

function seedWorkspace(
  wsId: string,
  count: number,
  prefix: string,
): { target: CoreTarget; db: DB } {
  const { db, rootId } = newDb();
  for (let i = 0; i < count; i++) {
    const id = insertFile(db, rootId, { relPath: `${prefix}${i}.mp4` });
    if (i % 5 === 0) setRating(db, id, i % 10);
  }
  return { target: coreTarget(wsId, db), db };
}

describe("searchWorkspaces", () => {
  const dbs: DB[] = [];
  afterEach(() => {
    for (const db of dbs) db.close();
    dbs.length = 0;
  });

  function track(db: DB): void {
    dbs.push(db);
  }

  it("returns empty results when no cores are provided", () => {
    expect(searchWorkspaces([], { limit: 10 })).toEqual({
      items: [],
      nextCursor: null,
    });
  });

  it("uses the single-workspace fast path without re-merge", () => {
    const ws = seedWorkspace("solo", 5, "solo/");
    track(ws.db);
    const query: SearchQuery = { limit: 2, cursor: 1, sort: "name" };

    const direct = searchFiles(ws.db, query);
    const got = searchWorkspaces([ws.target], query);

    expect(cursorOffset(got.nextCursor)).toBe(direct.nextCursor);
    expect(got.items.map((f) => [f.workspaceId, f.relPath])).toEqual(
      direct.items.map((f) => ["solo", f.relPath]),
    );
  });

  it("cross-workspace rows carry bookmarkSecs", () => {
    const a = newDb();
    const b = newDb();
    track(a.db);
    track(b.db);
    const fa = insertFile(a.db, a.rootId, { relPath: "a/clip.mp4" });
    const fb = insertFile(b.db, b.rootId, { relPath: "b/clip.mp4" });
    addBookmark(a.db, fa, 40);
    addBookmark(a.db, fa, 4);
    addBookmark(b.db, fb, 9);
    // Two workspaces take the merge path, which defers tags (skipTags) and
    // attaches them per workspace after the merge.
    const got = searchWorkspaces(
      [coreTarget("ws-a", a.db), coreTarget("ws-b", b.db)],
      { limit: 10, sort: "name" },
    );
    expect(got.items.map((f) => [f.workspaceId, f.bookmarkSecs])).toEqual([
      ["ws-a", [4, 40]],
      ["ws-b", [9]],
    ]);
  });

  it("applies an ext: directive in the All view across workspaces (#522)", () => {
    const a = newDb();
    const b = newDb();
    track(a.db);
    track(b.db);
    insertFile(a.db, a.rootId, { relPath: "a/clip.mp4" });
    insertFile(a.db, a.rootId, { relPath: "a/clip.mov" });
    insertFile(b.db, b.rootId, { relPath: "b/clip.mp4" });
    const got = searchWorkspaces(
      [coreTarget("ws-a", a.db), coreTarget("ws-b", b.db)],
      { q: "ext:mp4", limit: 10, sort: "name" },
    );
    expect(got.items.map((f) => [f.workspaceId, f.relPath])).toEqual([
      ["ws-a", "a/clip.mp4"],
      ["ws-b", "b/clip.mp4"],
    ]);
  });
  it("applies a numeric directive in the All view across workspaces (#524)", () => {
    const a = newDb();
    const b = newDb();
    track(a.db);
    track(b.db);
    insertFile(a.db, a.rootId, { relPath: "a/big.mp4", size: 2 * 1024 ** 3 });
    insertFile(a.db, a.rootId, { relPath: "a/small.mp4", size: 1024 });
    insertFile(b.db, b.rootId, { relPath: "b/big.mp4", size: 3 * 1024 ** 3 });
    const got = searchWorkspaces(
      [coreTarget("ws-a", a.db), coreTarget("ws-b", b.db)],
      { q: "size:>1gb", limit: 10, sort: "name" },
    );
    expect(got.items.map((f) => [f.workspaceId, f.relPath])).toEqual([
      ["ws-a", "a/big.mp4"],
      ["ws-b", "b/big.mp4"],
    ]);
  });

  it("applies rating: and is:fav in the All view across workspaces (#525)", () => {
    const a = newDb();
    const b = newDb();
    track(a.db);
    track(b.db);
    const aHit = insertFile(a.db, a.rootId, { relPath: "a/one.mp4" });
    const aLow = insertFile(a.db, a.rootId, { relPath: "a/two.mp4" });
    const bHit = insertFile(b.db, b.rootId, { relPath: "b/one.mp4" });
    insertFile(b.db, b.rootId, { relPath: "b/two.mp4" });
    setRating(a.db, aHit, 5);
    setFavorite(a.db, aHit, true);
    setRating(a.db, aLow, 1);
    setFavorite(a.db, aLow, true);
    setRating(b.db, bHit, 4);
    setFavorite(b.db, bHit, true);
    const got = searchWorkspaces(
      [coreTarget("ws-a", a.db), coreTarget("ws-b", b.db)],
      { q: "is:fav rating:>=4", limit: 10, sort: "name" },
    );
    expect(got.items.map((f) => [f.workspaceId, f.relPath])).toEqual([
      ["ws-a", "a/one.mp4"],
      ["ws-b", "b/one.mp4"],
    ]);
  });
});

describe("searchWorkspaces k-way merge", () => {
  const dbs: DB[] = [];
  afterEach(() => {
    for (const db of dbs) db.close();
    dbs.length = 0;
  });

  function track(db: DB): void {
    dbs.push(db);
  }

  it("matches naive merge for name sort across pages", () => {
    const a = seedWorkspace("aaa", 30, "a/");
    const b = seedWorkspace("bbb", 25, "b/");
    track(a.db);
    track(b.db);
    const cores = [a.target, b.target];

    for (const offset of [0, 10, 40, 50]) {
      const query: SearchQuery = { limit: 10, cursor: offset, sort: "name" };
      const got = searchWorkspaces(cores, query);
      const want = searchWorkspacesNaive(cores, query);
      expect(cursorOffset(got.nextCursor)).toBe(want.nextCursor);
      expect(got.items.map((f) => [f.workspaceId, f.relPath])).toEqual(
        want.items.map((f) => [f.workspaceId, f.relPath]),
      );
    }
  });

  it("matches naive merge for rating sort with a deep offset", () => {
    const a = seedWorkspace("ws-a", 60, "x/");
    const z = seedWorkspace("ws-z", 60, "y/");
    track(a.db);
    track(z.db);
    const cores = [a.target, z.target];
    const query: SearchQuery = { limit: 15, cursor: 55, sort: "rating" };
    const got = searchWorkspaces(cores, query);
    const want = searchWorkspacesNaive(cores, query);
    expect(cursorOffset(got.nextCursor)).toBe(want.nextCursor);
    expect(got.items.map((f) => [f.workspaceId, f.id])).toEqual(
      want.items.map((f) => [f.workspaceId, f.id]),
    );
  });

  it("reads a deep offset with one sorting query per workspace (#362)", () => {
    const a = seedWorkspace("ws-a", 600, "x/");
    const z = seedWorkspace("ws-z", 600, "y/");
    track(a.db);
    track(z.db);
    const cores = [a.target, z.target];
    const spies = [vi.spyOn(a.db, "prepare"), vi.spyOn(z.db, "prepare")];
    try {
      // Past MAX_LIMIT (500) per workspace, and far past one batch.
      const query: SearchQuery = { limit: 15, cursor: 1100, sort: "rating" };
      const got = searchWorkspaces(cores, query);
      // The page queries; attachTags reads files too, without a LIMIT.
      const sorts = spies
        .flatMap((spy) => spy.mock.calls)
        .filter(([sql]) => /FROM files\b[\s\S]*\bLIMIT \?/.test(sql));
      expect(sorts).toHaveLength(2);
      const want = searchWorkspacesNaive(cores, query);
      expect(cursorOffset(got.nextCursor)).toBe(want.nextCursor);
      expect(got.items.map((f) => [f.workspaceId, f.id])).toEqual(
        want.items.map((f) => [f.workspaceId, f.id]),
      );
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("reads a deep offset that leaves rows in every workspace (#362)", () => {
    const a = seedWorkspace("ws-a", 600, "x/");
    const z = seedWorkspace("ws-z", 600, "y/");
    track(a.db);
    track(z.db);
    const cores = [a.target, z.target];
    for (const sort of ["rating", "name"] as const) {
      const query: SearchQuery = { limit: 15, cursor: 300, sort };
      const got = searchWorkspaces(cores, query);
      const want = searchWorkspacesNaive(cores, query);
      expect(cursorOffset(got.nextCursor)).toBe(want.nextCursor);
      expect(got.items.map((f) => [f.workspaceId, f.id])).toEqual(
        want.items.map((f) => [f.workspaceId, f.id]),
      );
    }
  });
});

describe("keyset pagination equivalence", () => {
  const dbs: DB[] = [];
  afterEach(() => {
    for (const db of dbs) db.close();
    dbs.length = 0;
  });

  /** Shared rel_paths across workspaces force cross-ws sort-value ties; a
   *  captured_at mix (incl. NULLs) exercises the NULLs-last seek branches. */
  function seedTies(
    wsId: string,
    count: number,
  ): { target: CoreTarget; db: DB } {
    const { db, rootId } = newDb();
    for (let i = 0; i < count; i++) {
      const id = insertFile(db, rootId, {
        relPath: `shared/${i % 7}.mp4`.replace("/", `/${i}-`),
        capturedAt: i % 3 === 0 ? null : 1_700_000_000 + (i % 5),
      });
      if (i % 4 === 0) setRating(db, id, i % 6);
      // A last_accessed_at mix (NULLs + tied values) for the accessed sort;
      // recordAccess creates the file_meta row, then pin a deterministic value.
      if (i % 3 === 1) {
        recordAccess(db, id);
        db.prepare(
          "UPDATE file_meta SET last_accessed_at = ? WHERE meta_key = (SELECT meta_key FROM files WHERE id = ?)",
        ).run(1_600_000_000 + (i % 4), id);
      }
    }
    // A handful of genuinely identical rel_paths across both workspaces.
    for (let i = 0; i < 5; i++) {
      insertFile(db, rootId, { relPath: `tie/${i}.mp4`, capturedAt: null });
    }
    dbs.push(db);
    return { target: coreTarget(wsId, db), db };
  }

  it("walking keyed cursors matches one big page for every sort", () => {
    const a = seedTies("ws-a", 40);
    const b = seedTies("ws-b", 40);
    const cores = [a.target, b.target];
    const sorts: [string | undefined, "asc" | "desc"][] = [
      ["name", "asc"],
      ["name", "desc"],
      ["captured", "desc"],
      ["captured", "asc"],
      ["rating", "desc"],
      ["rating", "asc"],
      ["accessed", "desc"],
      ["accessed", "asc"],
      [undefined, "asc"],
      [undefined, "desc"],
    ];
    const keyFn = (f: FileRow) => `${f.workspaceId}:${f.id}`;
    for (const [sort, sortDir] of sorts) {
      const all = searchWorkspaces(cores, { sort, sortDir, limit: 500 }).items;
      const walked: FileRow[] = [];
      let cursor: SearchQuery["cursor"] = undefined;
      for (;;) {
        const page = searchWorkspaces(cores, {
          sort,
          sortDir,
          limit: 7,
          cursor,
        });
        walked.push(...page.items);
        if (page.nextCursor == null) break;
        cursor = page.nextCursor;
      }
      expect(walked.map(keyFn), `sort=${sort ?? "id"} ${sortDir}`).toEqual(
        all.map(keyFn),
      );
    }
  });

  // SQLite compares TEXT as UTF-8 bytes; a JS `<` compares UTF-16 code units.
  // The two disagree between U+E000–U+FFFF (full-width `（`) and astral
  // characters (emoji), so a merge on `<` could step past a row the next
  // page's seek then leaves behind (#485).
  it("walking a name sort keeps full-width and astral names in SQLite's order", () => {
    const seed = (wsId: string, relPaths: string[]) => {
      const { db, rootId } = newDb();
      for (const relPath of relPaths) insertFile(db, rootId, { relPath });
      dbs.push(db);
      return coreTarget(wsId, db);
    };
    const cores = [
      seed("ws-a", ["（1）.mp4", "～2.mp4"]),
      seed("ws-b", ["😀.mp4", "a.mp4"]),
    ];
    for (const sortDir of ["asc", "desc"] as const) {
      const walked: string[] = [];
      let cursor: SearchQuery["cursor"] = undefined;
      for (;;) {
        const page = searchWorkspaces(cores, {
          sort: "name",
          sortDir,
          limit: 1,
          cursor,
        });
        walked.push(...page.items.map((f) => f.relPath));
        if (page.nextCursor == null) break;
        cursor = page.nextCursor;
      }
      const want = ["a.mp4", "（1）.mp4", "～2.mp4", "😀.mp4"];
      expect(walked, sortDir).toEqual(
        sortDir === "asc" ? want : [...want].reverse(),
      );
    }
  });

  it("collection keyset walk matches one big collection page", () => {
    const a = seedTies("ws-a", 30);
    const b = seedTies("ws-b", 30);
    const cores = [a.target, b.target];
    // Restrict to every other file per workspace so the fileIds constraint is
    // exercised together with the seek batching (incl. stream refills).
    const refsFor = (t: { db: DB }, wsId: string): FileRef[] =>
      searchFiles(t.db, { limit: 500 })
        .items.filter((_, i) => i % 2 === 0)
        .map((f) => ({ workspaceId: wsId, fileId: f.id }));
    const refs = [...refsFor(a, "ws-a"), ...refsFor(b, "ws-b")];
    const keyFn = (f: FileRow) => `${f.workspaceId}:${f.id}`;

    const all = searchCollection(cores, refs, { sort: "name", limit: 500 });
    const walked: FileRow[] = [];
    let cursor: SearchQuery["cursor"] = undefined;
    for (;;) {
      const page = searchCollection(cores, refs, {
        sort: "name",
        limit: 5,
        cursor,
      });
      walked.push(...page.items);
      if (page.nextCursor == null) break;
      cursor = page.nextCursor;
    }
    expect(walked.map(keyFn)).toEqual(all.items.map(keyFn));
  });

  it("single-workspace keyed walk matches the offset walk", () => {
    const a = seedTies("solo", 35);
    const keyFn = (f: FileRow) => f.id;
    const all = searchWorkspaces([a.target], { sort: "captured", limit: 500 });
    const walked: FileRow[] = [];
    let cursor: SearchQuery["cursor"] = undefined;
    for (;;) {
      const page = searchWorkspaces([a.target], {
        sort: "captured",
        limit: 6,
        cursor,
      });
      walked.push(...page.items);
      if (page.nextCursor == null) break;
      cursor = page.nextCursor;
    }
    expect(walked.map(keyFn)).toEqual(all.items.map(keyFn));
  });

  it("pages backward without repeating files when earlier rows are deleted (single and multi-workspace, all sorts)", () => {
    const sorts: Array<[string | undefined, "asc" | "desc"]> = [
      [undefined, "asc"],
      [undefined, "desc"],
      ["name", "asc"],
      ["name", "desc"],
      ["rating", "desc"],
      ["rating", "asc"],
      ["captured", "desc"],
      ["captured", "asc"],
      ["btime", "desc"],
      ["btime", "asc"],
      ["addedAt", "desc"],
      ["addedAt", "asc"],
      ["accessed", "desc"],
      ["accessed", "asc"],
      ["hash", "asc"],
      ["hash", "desc"],
    ];
    for (const [sort, sortDir] of sorts) {
      for (const multi of [false, true]) {
        const a = seedTies(`bw-a-${sort ?? "id"}-${sortDir}-${multi}`, 10);
        const cores = multi
          ? [
              a.target,
              seedTies(`bw-b-${sort ?? "id"}-${sortDir}-${multi}`, 10).target,
            ]
          : [a.target];
        const keyFn = (f: FileRow) => `${f.workspaceId}:${f.id}`;
        const allBefore = searchWorkspaces(cores, {
          sort,
          sortDir,
          limit: 500,
        }).items;

        // Walk forward 2 pages of 4 (rows 0..3, 4..7), then land on page 3 (8..11).
        const p1 = searchWorkspaces(cores, { sort, sortDir, limit: 4 });
        const p2 = searchWorkspaces(cores, {
          sort,
          sortDir,
          limit: 4,
          cursor: p1.nextCursor ?? undefined,
        });
        const p3 = searchWorkspaces(cores, {
          sort,
          sortDir,
          limit: 4,
          cursor: p2.nextCursor ?? undefined,
        });
        expect(p3.items.map(keyFn)).toEqual(allBefore.slice(8, 12).map(keyFn));

        // Remove the first 2 rows (and row 8, the boundary row itself, on single).
        const toDelete = multi
          ? [allBefore[0], allBefore[1]]
          : [allBefore[0], allBefore[1], allBefore[8]];
        for (const row of toDelete) {
          const target = cores.find((c) => c.id === row.workspaceId)!;
          target.core.db
            .prepare("UPDATE files SET deleted_at = 1 WHERE id = ?")
            .run(row.id);
        }

        // Page backward from p3: must end right before p3's first item, with no overlap.
        const back2 = searchWorkspaces(cores, {
          sort,
          sortDir,
          limit: 4,
          cursor: p3.prevCursor ?? undefined,
        });
        expect(back2.items.map(keyFn)).toEqual(
          allBefore.slice(4, 8).map(keyFn),
        );
        expect(back2.prevCursor).not.toBeNull();

        // Page backward again: only 2 rows remain above (rows 2 and 3), so prevCursor is null.
        const back1 = searchWorkspaces(cores, {
          sort,
          sortDir,
          limit: 4,
          cursor: back2.prevCursor ?? undefined,
        });
        expect(back1.items.map(keyFn)).toEqual(
          allBefore.slice(2, 4).map(keyFn),
        );
        expect(back1.prevCursor).toBeNull();
      }
    }
  });
});

describe("searchCollection", () => {
  const dbs: DB[] = [];
  afterEach(() => {
    for (const db of dbs) db.close();
    dbs.length = 0;
  });

  it("returns empty results for empty refs", () => {
    const ws = seedWorkspace("solo", 3, "x/");
    dbs.push(ws.db);
    expect(
      searchCollection([ws.target], [], { limit: 10, sort: "name" }),
    ).toEqual({ items: [], nextCursor: null });
  });

  it("returns empty results when refs do not match any core", () => {
    const ws = seedWorkspace("solo", 3, "x/");
    dbs.push(ws.db);
    const refs: FileRef[] = searchFiles(ws.db, { limit: 100 }).items.map(
      (f) => ({ workspaceId: "missing-ws", fileId: f.id }),
    );
    expect(
      searchCollection([ws.target], refs, { limit: 10, sort: "name" }),
    ).toEqual({ items: [], nextCursor: null });
  });

  it("uses the single-workspace fast path for collection membership", () => {
    const ws = seedWorkspace("solo", 5, "solo/");
    dbs.push(ws.db);
    const refs: FileRef[] = searchFiles(ws.db, { limit: 100 }).items.map(
      (f) => ({ workspaceId: "solo", fileId: f.id }),
    );
    const query: SearchQuery = { limit: 2, cursor: 1, sort: "name" };

    const direct = searchFiles(ws.db, {
      ...query,
      fileIds: refs.map((r) => r.fileId),
    });
    const got = searchCollection([ws.target], refs, query);

    expect(cursorOffset(got.nextCursor)).toBe(direct.nextCursor);
    expect(got.items.map((f) => [f.workspaceId, f.relPath])).toEqual(
      direct.items.map((f) => ["solo", f.relPath]),
    );
  });
});

describe("searchCollection k-way merge", () => {
  const dbs: DB[] = [];
  afterEach(() => {
    for (const db of dbs) db.close();
    dbs.length = 0;
  });

  it("paginates collection membership across workspaces", () => {
    const a = seedWorkspace("col-a", 20, "a/");
    const b = seedWorkspace("col-b", 20, "b/");
    dbs.push(a.db, b.db);
    const cores = [a.target, b.target];
    const refs: FileRef[] = [
      ...searchFiles(a.db, { limit: 100 }).items.map((f) => ({
        workspaceId: "col-a",
        fileId: f.id,
      })),
      ...searchFiles(b.db, { limit: 100 }).items.map((f) => ({
        workspaceId: "col-b",
        fileId: f.id,
      })),
    ];

    const page0 = searchCollection(cores, refs, {
      limit: 10,
      cursor: 0,
      sort: "name",
    });
    const page1 = searchCollection(cores, refs, {
      limit: 10,
      cursor: 10,
      sort: "name",
    });
    expect(page0.items).toHaveLength(10);
    expect(page1.items).toHaveLength(10);
    expect(cursorOffset(page0.nextCursor)).toBe(10);

    const merged = [...page0.items, ...page1.items];
    const paths = merged.map((f) => f.relPath);
    expect(paths).toEqual(
      [...merged]
        .sort(
          (x, y) =>
            cmpStr(
              naturalNameKey(x.relPath),
              naturalNameKey(y.relPath),
              "asc",
            ) ||
            x.workspaceId.localeCompare(y.workspaceId) ||
            x.id - y.id,
        )
        .map((f) => f.relPath),
    );
    expect(new Set(merged.map((f) => `${f.workspaceId}:${f.id}`)).size).toBe(
      20,
    );
  });

  it("walks cursor pages without overlap and ends with a null nextCursor", () => {
    const a = seedWorkspace("cur-a", 8, "a/");
    const b = seedWorkspace("cur-b", 7, "b/");
    dbs.push(a.db, b.db);
    const cores = [a.target, b.target];
    const refs: FileRef[] = [
      ...searchFiles(a.db, { limit: 100 }).items.map((f) => ({
        workspaceId: "cur-a",
        fileId: f.id,
      })),
      ...searchFiles(b.db, { limit: 100 }).items.map((f) => ({
        workspaceId: "cur-b",
        fileId: f.id,
      })),
    ];

    const seen = new Set<string>();
    let cursor: number | SearchCursor = 0;
    let pageCount = 0;
    const limit = 5;

    while (true) {
      const page = searchCollection(cores, refs, {
        limit,
        cursor,
        sort: "name",
      });
      pageCount++;
      for (const f of page.items) {
        const key = `${f.workspaceId}:${f.id}`;
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
      if (page.nextCursor == null) {
        expect(page.items.length).toBeLessThanOrEqual(limit);
        break;
      }
      expect(page.items).toHaveLength(limit);
      cursor = page.nextCursor;
    }

    expect(seen.size).toBe(15);
    expect(pageCount).toBe(3);
  });
});

// The cap cases seed a couple of thousand manual tags one at a time, which takes
// several seconds on a CI runner, so they get more than the default 5s.
describe("listExtensionsWorkspaces (#731)", () => {
  it("counts live files per extension across workspaces, most first", () => {
    const a = newDb();
    const b = newDb();
    try {
      insertFile(a.db, a.rootId, { relPath: "a1.mp4" });
      insertFile(a.db, a.rootId, { relPath: "a2.mp4" });
      const gone = insertFile(a.db, a.rootId, { relPath: "gone.mkv" });
      a.db.prepare("UPDATE files SET deleted_at = 1 WHERE id = ?").run(gone);
      insertFile(a.db, a.rootId, { relPath: "README", ext: "" });
      insertFile(b.db, b.rootId, { relPath: "b1.mp4" });
      insertFile(b.db, b.rootId, { relPath: "b2.png", kind: "image" });

      const res = listExtensionsWorkspaces([
        coreTarget("w1", a.db),
        coreTarget("w2", b.db),
      ]);
      expect(res.extensions).toEqual([
        { ext: "mp4", fileCount: 3, workspaceIds: ["w1", "w2"] },
        { ext: "png", fileCount: 1, workspaceIds: ["w2"] },
      ]);
    } finally {
      a.db.close();
      b.db.close();
    }
  });
});

describe("listTagsWorkspaces", { timeout: 15_000 }, () => {
  /** One file carrying `manualCount` manual tags plus every given generated tag. */
  function seedTags(
    manualCount: number,
    generated: [namespace: string, name: string][],
  ): DB {
    const { db, rootId } = newDb();
    const file = insertFile(db, rootId, { relPath: "a.mp4" });
    for (let i = 0; i < manualCount; i++) {
      addManualTag(db, file, `t${String(i).padStart(5, "0")}`);
    }
    for (const [namespace, name] of generated) {
      addFileTag(db, file, upsertTag(db, namespace, name), "auto-meta", null);
    }
    return db;
  }

  it("returns the whole catalog untruncated below the cap", () => {
    const db = seedTags(3, [["res", "4k"]]);
    const res = listTagsWorkspaces([coreTarget("w1", db)]);
    expect(res.truncated).toBe(false);
    expect(res.tags).toHaveLength(4);
    db.close();
  });

  it("keeps generated tags when the manual ones alone fill the cap", () => {
    // Sorting puts manual tags first, so a plain slice() would drop every
    // generated tag here — and with it every completion for a resolution.
    const db = seedTags(MAX_TAG_LIST + 500, [
      ["res", "4k"],
      ["dur", "long"],
    ]);
    const res = listTagsWorkspaces([coreTarget("w1", db)]);

    expect(res.truncated).toBe(true);
    expect(res.tags).toHaveLength(MAX_TAG_LIST);
    expect(
      res.tags.filter((tag) => tag.pipelineOwned).map((tag) => tag.qualified),
    ).toEqual(["dur:long", "res:4k"]);
    // Manual tags take everything the generated ones left, and the concatenation
    // keeps the sort: user-owned first, then namespaces.
    expect(res.tags.filter((tag) => !tag.pipelineOwned)).toHaveLength(
      MAX_TAG_LIST - 2,
    );
    expect(res.tags[0].qualified).toBe("t00000");
    db.close();
  });

  it("splits the cap when both classes are over their share", () => {
    const generated: [string, string][] = Array.from(
      { length: MAX_TAG_LIST },
      (_, i) => ["codec", `c${String(i).padStart(5, "0")}`],
    );
    const db = seedTags(MAX_TAG_LIST, generated);
    const res = listTagsWorkspaces([coreTarget("w1", db)]);

    expect(res.tags).toHaveLength(MAX_TAG_LIST);
    expect(res.tags.filter((tag) => tag.pipelineOwned)).toHaveLength(
      MAX_TAG_LIST / 2,
    );
    expect(res.tags.filter((tag) => !tag.pipelineOwned)).toHaveLength(
      MAX_TAG_LIST / 2,
    );
    db.close();
  });

  it("cuts nothing at exactly the cap and one tag at one over it", () => {
    const exact = seedTags(MAX_TAG_LIST, []);
    expect(listTagsWorkspaces([coreTarget("w1", exact)])).toMatchObject({
      truncated: false,
    });
    expect(listTagsWorkspaces([coreTarget("w1", exact)]).tags).toHaveLength(
      MAX_TAG_LIST,
    );
    exact.close();

    const over = seedTags(MAX_TAG_LIST + 1, []);
    const res = listTagsWorkspaces([coreTarget("w1", over)]);
    expect(res.truncated).toBe(true);
    expect(res.tags).toHaveLength(MAX_TAG_LIST);
    over.close();
  });

  it("gives the whole cap to generated tags when there are no manual ones", () => {
    const generated: [string, string][] = Array.from(
      { length: MAX_TAG_LIST + 100 },
      (_, i) => ["codec", `c${String(i).padStart(5, "0")}`],
    );
    const db = seedTags(0, generated);
    const res = listTagsWorkspaces([coreTarget("w1", db)]);

    // Nothing is held back for a class that has no members.
    expect(res.tags).toHaveLength(MAX_TAG_LIST);
    expect(res.tags.every((tag) => tag.pipelineOwned)).toBe(true);
    db.close();
  });

  it("shares the generated tags' room across their namespaces", () => {
    // codec is the open set (ffprobe names them), so sorted by namespace it
    // would take the whole share and leave res / orient with nothing.
    const generated: [string, string][] = Array.from(
      { length: MAX_TAG_LIST },
      (_, i) => ["codec", `c${String(i).padStart(5, "0")}`],
    );
    generated.push(["res", "4k"], ["orient", "vertical"]);
    const db = seedTags(MAX_TAG_LIST, generated);
    const res = listTagsWorkspaces([coreTarget("w1", db)]);

    expect(res.tags.map((tag) => tag.qualified)).toContain("res:4k");
    expect(res.tags.map((tag) => tag.qualified)).toContain("orient:vertical");
    expect(res.tags).toHaveLength(MAX_TAG_LIST);
    db.close();
  });

  it("folds the same tag across workspaces before the cap is applied", () => {
    const a = seedTags(2, [["res", "4k"]]);
    const b = seedTags(2, [["res", "4k"]]);
    const res = listTagsWorkspaces([coreTarget("w1", a), coreTarget("w2", b)]);

    expect(res.truncated).toBe(false);
    expect(res.tags).toHaveLength(3);
    expect(res.tags.find((tag) => tag.qualified === "res:4k")).toMatchObject({
      fileCount: 2,
      workspaceIds: ["w1", "w2"],
    });
    a.close();
    b.close();
  });

  it("keeps every tag of the workspaces in view when the catalog is over the cap", () => {
    // The other workspace's tags sort first ("o…" ahead of "t…"), so a cap
    // taken over the whole catalog would cut the view's own.
    const { db: elsewhere, rootId } = newDb();
    const file = insertFile(elsewhere, rootId, { relPath: "b.mp4" });
    for (let i = 0; i < MAX_TAG_LIST; i++) {
      addManualTag(elsewhere, file, `o${String(i).padStart(5, "0")}`);
    }
    const here = seedTags(10, [["res", "4k"]]);
    const cores = [coreTarget("w1", elsewhere), coreTarget("w2", here)];

    const unpreferred = listTagsWorkspaces(cores);
    expect(unpreferred.tags.map((tag) => tag.qualified)).not.toContain(
      "t00009",
    );

    const res = listTagsWorkspaces(cores, ["w2"]);
    expect(res.truncated).toBe(true);
    expect(res.tags).toHaveLength(MAX_TAG_LIST);
    const names = res.tags.map((tag) => tag.qualified);
    for (let i = 0; i < 10; i++) {
      expect(names).toContain(`t${String(i).padStart(5, "0")}`);
    }
    expect(names).toContain("res:4k");
    // The rest of the room goes to the other workspace, and the catalog keeps
    // its order: the view's tags are not moved to the front.
    expect(names.filter((name) => name.startsWith("o"))).toHaveLength(
      MAX_TAG_LIST - 11,
    );
    expect(names[0]).toBe("o00000");
    elsewhere.close();
    here.close();
  });

  it("caps the view's own tags when they alone are over the cap", () => {
    // Names no tag in view shares ("a…" sorts first), so they stay the other
    // workspace's alone and would be kept by a cap that ignored the view.
    const { db: elsewhere, rootId } = newDb();
    const file = insertFile(elsewhere, rootId, { relPath: "b.mp4" });
    for (let i = 0; i < 5; i++) addManualTag(elsewhere, file, `a${i}`);
    const here = seedTags(MAX_TAG_LIST + 5, [["res", "4k"]]);
    const res = listTagsWorkspaces(
      [coreTarget("w1", elsewhere), coreTarget("w2", here)],
      ["w2"],
    );

    expect(res.tags).toHaveLength(MAX_TAG_LIST);
    // No room is left for the other workspace; every one kept is held in
    // view, the generated one among them.
    expect(res.tags.some((tag) => tag.qualified.startsWith("a"))).toBe(false);
    expect(res.tags.every((tag) => tag.workspaceIds.includes("w2"))).toBe(true);
    expect(res.tags.map((tag) => tag.qualified)).toContain("res:4k");
    elsewhere.close();
    here.close();
  });
});

describe("filesByIdsWorkspaces", () => {
  it("returns each workspace's rows as they stand, stamped and tagged", () => {
    const a = newDb();
    const b = newDb();
    const a1 = insertFile(a.db, a.rootId, { relPath: "a1.mp4" });
    const a2 = insertFile(a.db, a.rootId, { relPath: "a2.mp4" });
    const b1 = insertFile(b.db, b.rootId, { relPath: "b1.mp4" });
    setFavorite(a.db, a1, true);
    addManualTag(a.db, a2, "beach");

    const rows = filesByIdsWorkspaces(
      [coreTarget("w1", a.db), coreTarget("w2", b.db)],
      [
        { workspaceId: "w1", fileIds: [a1, a2] },
        { workspaceId: "w2", fileIds: [b1] },
      ],
    );

    expect(rows.map((r) => [r.workspaceId, r.id])).toEqual([
      ["w1", a1],
      ["w1", a2],
      ["w2", b1],
    ]);
    expect(rows[0].favorite).toBe(1);
    expect(rows[0].tags).toEqual([]);
    expect(rows[1].tags?.map((tag) => tag.name)).toEqual(["beach"]);
    a.db.close();
    b.db.close();
  });

  it("leaves out a file that is gone, and one asked for twice comes back once", () => {
    const { db, rootId } = newDb();
    const kept = insertFile(db, rootId, { relPath: "kept.mp4" });
    const dropped = insertFile(db, rootId, { relPath: "dropped.mp4" });
    const removed = insertFile(db, rootId, { relPath: "removed.mp4" });
    db.prepare("UPDATE files SET deleted_at = 1 WHERE id = ?").run(dropped);
    db.prepare("DELETE FROM files WHERE id = ?").run(removed);

    const rows = filesByIdsWorkspaces(
      [coreTarget("w1", db)],
      [{ workspaceId: "w1", fileIds: [kept, dropped, removed, kept] }],
    );

    expect(rows.map((r) => r.id)).toEqual([kept]);
    db.close();
  });

  it("fails rather than report a workspace it could not read as empty", () => {
    // The caller drops every file that does not come back, so answering with
    // nothing here would empty the selection over a database that only
    // failed to open.
    const { db, rootId } = newDb();
    const id = insertFile(db, rootId, { relPath: "a.mp4" });
    expect(() =>
      filesByIdsWorkspaces(
        [coreTarget("w1", db)],
        [
          { workspaceId: "w1", fileIds: [id] },
          { workspaceId: "elsewhere", fileIds: [id] },
        ],
      ),
    ).toThrow(/not readable/);
    db.close();
  });
});

describe("listHistoryWorkspaces over a shared library", () => {
  it("lists a play of content both workspaces hold once, across pages", () => {
    const { dbs, cleanup } = newSharedDbs(2);
    try {
      const [a, b] = dbs;
      const file = (ws: (typeof dbs)[number], rel: string, hash: string) =>
        insertFile(ws.db, ws.rootId, {
          relPath: rel,
          root: ws.root,
          contentHash: hash,
        });
      file(a, "same.mp4", "h");
      file(b, "same.mp4", "h");
      file(a, "onlyA.mp4", "x");
      file(b, "onlyB.mp4", "y");
      // Newest first: h, x, y, h, x, y, h — no file twice in a row in either
      // workspace, so neither collapses a run.
      const play = a.db.prepare(
        "INSERT INTO play_history (meta_key, played_at, via) VALUES (?, ?, 'browser')",
      );
      ["h", "y", "x", "h", "y", "x", "h"].forEach((key, i) =>
        play.run(key, i + 1),
      );
      const targets = [coreTarget("a", a.db), coreTarget("b", b.db)];

      const all = listHistoryWorkspaces(targets, { limit: 100 });
      expect(all.items.map((e) => e.playedAt)).toEqual([7, 6, 5, 4, 3, 2, 1]);
      // The copy in "a" stands for a play both hold.
      expect(all.items[0].workspaceId).toBe("a");

      const paged: number[] = [];
      let cursor: HistoryQuery["cursor"] = 0;
      while (cursor !== undefined) {
        const page = listHistoryWorkspaces(targets, { limit: 2, cursor });
        paged.push(...page.items.map((e) => e.historyId));
        cursor = page.nextCursor ?? undefined;
      }
      expect(paged).toEqual(all.items.map((e) => e.historyId));
    } finally {
      cleanup();
    }
  });
});

// #770: each workspace samples by A-Res key and the merge keeps the smallest
// keys overall, so the weights survive the All view and collections (a shuffle
// of the union would give each workspace's pick an even chance).
describe("randomWorkspaces / randomCollection weighting", () => {
  const dbs: DB[] = [];
  afterEach(() => {
    vi.restoreAllMocks();
    for (const db of dbs) db.close();
    dbs.length = 0;
  });

  /** Workspace "a" holds a file opened today, "b" an untouched one. */
  function seed(): { cores: CoreTarget[]; today: FileRef; untouched: FileRef } {
    const a = newDb();
    const b = newDb();
    dbs.push(a.db, b.db);
    const todayId = insertFile(a.db, a.rootId, { relPath: "today.mp4" });
    recordAccess(a.db, todayId);
    const untouchedId = insertFile(b.db, b.rootId, { relPath: "new.mp4" });
    return {
      cores: [coreTarget("a", a.db), coreTarget("b", b.db)],
      today: { workspaceId: "a", fileId: todayId },
      untouched: { workspaceId: "b", fileId: untouchedId },
    };
  }

  function shareOf(pick: () => FileRow[], target: FileRef, n: number): number {
    vi.spyOn(Math, "random").mockImplementation(seeded(7));
    let hits = 0;
    for (let i = 0; i < n; i++) {
      const [row] = pick();
      if (row.workspaceId === target.workspaceId && row.id === target.fileId)
        hits++;
    }
    return hits / n;
  }

  it("keeps the weighting across workspaces in the All view", () => {
    const { cores, today } = seed();
    // Expected 0.3 / (0.3 + 1.5) = 1/6; a shuffle of the union gives 1/2.
    const share = shareOf(
      () => randomWorkspaces(cores, { limit: 1 }),
      today,
      2000,
    );
    expect(share).toBeGreaterThan(0.11);
    expect(share).toBeLessThan(0.22);
  });

  it("keeps the weighting across workspaces in a collection", () => {
    const { cores, today, untouched } = seed();
    const share = shareOf(
      () => randomCollection(cores, [today, untouched], { limit: 1 }),
      today,
      2000,
    );
    expect(share).toBeGreaterThan(0.11);
    expect(share).toBeLessThan(0.22);
  });

  it("lowers a file shown this session only in its own workspace", () => {
    const a = newDb();
    const b = newDb();
    dbs.push(a.db, b.db);
    const inA = insertFile(a.db, a.rootId, { relPath: "a.mp4" });
    const inB = insertFile(b.db, b.rootId, { relPath: "b.mp4" });
    // The same file ID in both, so only the workspace tells them apart.
    expect(inA).toBe(inB);
    const cores = [coreTarget("a", a.db), coreTarget("b", b.db)];
    const shown = { workspaceId: "a", fileId: inA };
    // Expected 0.2 / 1.2 = 1/6 for the shown one; 1/2 if both were lowered
    // or neither.
    const share = shareOf(
      () => randomWorkspaces(cores, { limit: 1 }, [shown]),
      shown,
      2000,
    );
    expect(share).toBeGreaterThan(0.11);
    expect(share).toBeLessThan(0.22);
  });

  it("passes the random order on, in the All view and a collection", () => {
    const { cores, today, untouched } = seed();
    for (const pick of [
      () => randomWorkspaces(cores, { limit: 1 }, undefined, "random"),
      () =>
        randomCollection(
          cores,
          [today, untouched],
          { limit: 1 },
          undefined,
          "random",
        ),
    ]) {
      vi.restoreAllMocks();
      const share = shareOf(pick, today, 2000);
      expect(share).toBeGreaterThan(0.42);
      expect(share).toBeLessThan(0.58);
    }
  });

  it("returns every file, strongest pick first, with its workspace", () => {
    const { cores } = seed();
    const rows = randomWorkspaces(cores, { limit: 10 });
    expect(rows.map((r) => r.workspaceId).sort()).toEqual(["a", "b"]);
  });
});

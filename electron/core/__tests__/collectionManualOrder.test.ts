// The "manual" sort: a collection's own item order, which lives in the app settings
// rather than in any SQL column. Covers both halves — persisting the order
// (Workspaces.reorderCollectionItems) and reading it back (searchCollectionManual).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Core } from "../index.js";
import type { DB } from "../db.js";
import {
  searchCollection,
  searchCollectionManual,
  type CoreTarget,
  type OrderedRef,
} from "../crossWorkspace.js";
import type { SearchQuery, SearchResult } from "../types.js";
import { insertFile, newDb } from "./helpers.js";

// workspaces.ts reads/writes its settings under <userData>; point it at a throwaway dir.
let userData = "";
vi.mock("electron", () => ({ app: { getPath: () => userData } }));

const { Workspaces } = await import("../workspaces.js");
const { WATCH_LATER_ID } = await import("../../../shared/workspaceIds.js");

beforeEach(() => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-manualorder-"));
});

afterEach(() => {
  fs.rmSync(userData, { recursive: true, force: true });
});

function coreTarget(id: string, db: DB): CoreTarget {
  return { id, core: { db } as Core };
}

/** A workspace holding `count` files named 001.mp4, 002.mp4, ... */
function seedWorkspace(
  count: number,
  seed?: (i: number) => Partial<{ kind: "video" | "image"; rating: number }>,
): { db: DB; ids: number[] } {
  const { db, rootId } = newDb();
  const ids: number[] = [];
  for (let i = 1; i <= count; i++) {
    const extra = seed?.(i) ?? {};
    const id = insertFile(db, rootId, {
      relPath: `${String(i).padStart(3, "0")}.${extra.kind === "image" ? "jpg" : "mp4"}`,
      kind: extra.kind ?? "video",
    });
    if (extra.rating != null) {
      db.prepare(
        `INSERT INTO file_meta (meta_key, rating) VALUES ((SELECT meta_key FROM files WHERE id = ?), ?)
         ON CONFLICT(meta_key) DO UPDATE SET rating = excluded.rating`,
      ).run(id, extra.rating);
    }
    ids.push(id);
  }
  return { db, ids };
}

function refsOf(wsId: string, ids: number[]): OrderedRef[] {
  return ids.map((fileId, position) => ({
    workspaceId: wsId,
    fileId,
    position,
  }));
}

function pathsOf(res: SearchResult): string[] {
  return res.items.map((i) => i.relPath);
}

/** Page through the manual sort, collecting every row in order. */
function pageAll(
  cores: CoreTarget[],
  refs: OrderedRef[],
  query: SearchQuery,
): string[] {
  const out: string[] = [];
  let cursor: SearchResult["nextCursor"] = null;
  let guard = 0;
  do {
    const res: SearchResult = searchCollectionManual(cores, refs, {
      ...query,
      cursor: cursor ?? undefined,
    });
    out.push(...pathsOf(res));
    cursor = res.nextCursor;
  } while (cursor != null && guard++ < 100);
  return out;
}

describe("searchCollectionManual", () => {
  it("returns rows in the refs order, not the DB's", () => {
    const { db, ids } = seedWorkspace(5);
    const cores = [coreTarget("ws1", db)];
    // Deliberately not ascending by id.
    const order = [ids[3], ids[0], ids[4], ids[1], ids[2]];
    const res = searchCollectionManual(cores, refsOf("ws1", order), {});
    expect(pathsOf(res)).toEqual([
      "004.mp4",
      "001.mp4",
      "005.mp4",
      "002.mp4",
      "003.mp4",
    ]);
  });

  it("keeps the order across pages", () => {
    const { db, ids } = seedWorkspace(10);
    const cores = [coreTarget("ws1", db)];
    const order = [...ids].reverse();
    expect(pageAll(cores, refsOf("ws1", order), { limit: 3 })).toEqual([
      "010.mp4",
      "009.mp4",
      "008.mp4",
      "007.mp4",
      "006.mp4",
      "005.mp4",
      "004.mp4",
      "003.mp4",
      "002.mp4",
      "001.mp4",
    ]);
  });

  it("reports no next cursor once the refs run out", () => {
    const { db, ids } = seedWorkspace(3);
    const cores = [coreTarget("ws1", db)];
    const res = searchCollectionManual(cores, refsOf("ws1", ids), {
      limit: 10,
    });
    expect(res.nextCursor).toBeNull();
    expect(res.items).toHaveLength(3);
  });

  it("interleaves workspaces exactly as the refs say", () => {
    const a = seedWorkspace(3);
    const b = seedWorkspace(3);
    const cores = [coreTarget("wsA", a.db), coreTarget("wsB", b.db)];
    const refs: OrderedRef[] = [
      { workspaceId: "wsB", fileId: b.ids[2], position: 0 },
      { workspaceId: "wsA", fileId: a.ids[0], position: 1 },
      { workspaceId: "wsB", fileId: b.ids[0], position: 2 },
      { workspaceId: "wsA", fileId: a.ids[1], position: 3 },
    ];
    const res = searchCollectionManual(cores, refs, {});
    expect(res.items.map((i) => `${i.workspaceId}/${i.relPath}`)).toEqual([
      "wsB/003.mp4",
      "wsA/001.mp4",
      "wsB/001.mp4",
      "wsA/002.mp4",
    ]);
  });

  it("keeps the relative manual order when a filter drops entries", () => {
    const { db, ids } = seedWorkspace(6, (i) => ({
      kind: i % 2 === 0 ? "image" : "video",
    }));
    const cores = [coreTarget("ws1", db)];
    const order = [...ids].reverse();
    const res = searchCollectionManual(cores, refsOf("ws1", order), {
      kinds: ["video"],
    });
    expect(pathsOf(res)).toEqual(["005.mp4", "003.mp4", "001.mp4"]);
  });

  it("fills whole pages even when a filter drops most refs", () => {
    const { db, ids } = seedWorkspace(20, (i) => ({
      kind: i % 5 === 0 ? "video" : "image",
    }));
    const cores = [coreTarget("ws1", db)];
    const res = searchCollectionManual(cores, refsOf("ws1", ids), {
      kinds: ["video"],
      limit: 2,
    });
    expect(pathsOf(res)).toEqual(["005.mp4", "010.mp4"]);
    // The remaining two matches are still reachable through the cursor.
    expect(
      pageAll(cores, refsOf("ws1", ids), { kinds: ["video"], limit: 2 }),
    ).toEqual(["005.mp4", "010.mp4", "015.mp4", "020.mp4"]);
  });

  it("resumes from a plain numeric cursor, the way backward paging sends it", () => {
    // filesSearchPreviousCursor emits an offset with no seek key and expects the
    // main process to count from the start. Manual order used to discard it and
    // hand back the head of the collection in the middle of the list.
    const { db, ids } = seedWorkspace(10);
    const cores = [coreTarget("ws1", db)];
    const res = searchCollectionManual(cores, refsOf("ws1", ids), {
      limit: 3,
      cursor: 4,
    });
    expect(pathsOf(res)).toEqual(["005.mp4", "006.mp4", "007.mp4"]);
  });

  it("counts real rows, not refs, when a filter thins the numeric offset", () => {
    const { db, ids } = seedWorkspace(10, (i) => ({
      kind: i % 2 === 0 ? "image" : "video",
    }));
    const cores = [coreTarget("ws1", db)];
    // Videos are 001, 003, 005, 007, 009 — skipping two rows lands on 005.
    const res = searchCollectionManual(cores, refsOf("ws1", ids), {
      kinds: ["video"],
      limit: 2,
      cursor: 2,
    });
    expect(pathsOf(res)).toEqual(["005.mp4", "007.mp4"]);
  });

  it("returns the same rows whether a page is reached forwards or by offset", () => {
    const { db, ids } = seedWorkspace(12);
    const cores = [coreTarget("ws1", db)];
    const refs = refsOf("ws1", ids);
    const first = searchCollectionManual(cores, refs, { limit: 4 });
    const second = searchCollectionManual(cores, refs, {
      limit: 4,
      cursor: first.nextCursor ?? undefined,
    });
    const byOffset = searchCollectionManual(cores, refs, {
      limit: 4,
      cursor: 4,
    });
    expect(pathsOf(byOffset)).toEqual(pathsOf(second));
  });

  // Playing a file takes it off Watch Later while the list is being paged.
  describe("files leave between two pages", () => {
    /** The page after the first four, with `gone` (from 0) taken off. */
    function nextPage(gone: number[]): string[] {
      const { db, ids } = seedWorkspace(10);
      const cores = [coreTarget("ws1", db)];
      const refs = refsOf("ws1", ids);
      const first = searchCollectionManual(cores, refs, { limit: 4 });
      const left = refs.filter((_, i) => !gone.includes(i));
      return pathsOf(
        searchCollectionManual(cores, left, {
          limit: 4,
          cursor: first.nextCursor ?? undefined,
        }),
      );
    }

    it("skips none when every file shown so far is gone", () => {
      expect(nextPage([0, 1, 2, 3])).toEqual([
        "005.mp4",
        "006.mp4",
        "007.mp4",
        "008.mp4",
      ]);
    });

    it("goes on after them when the next one is gone too", () => {
      expect(nextPage([0, 2, 4])).toEqual([
        "006.mp4",
        "007.mp4",
        "008.mp4",
        "009.mp4",
      ]);
    });

    it("ends when nothing is left after them", () => {
      expect(nextPage([4, 5, 6, 7, 8, 9])).toEqual([]);
    });

    it("pages backward without repeating files when earlier items leave", () => {
      const { db, ids } = seedWorkspace(12);
      const cores = [coreTarget("ws1", db)];
      const refs = refsOf("ws1", ids);
      const p1 = searchCollectionManual(cores, refs, { limit: 4 });
      const p2 = searchCollectionManual(cores, refs, {
        limit: 4,
        cursor: p1.nextCursor ?? undefined,
      });
      const p3 = searchCollectionManual(cores, refs, {
        limit: 4,
        cursor: p2.nextCursor ?? undefined,
      });
      expect(pathsOf(p3)).toEqual(["009.mp4", "010.mp4", "011.mp4", "012.mp4"]);

      // Drop the first two items (001, 002) and the boundary item itself (009).
      const left = refs.filter((_, i) => i !== 0 && i !== 1 && i !== 8);
      const back2 = searchCollectionManual(cores, left, {
        limit: 4,
        cursor: p3.prevCursor ?? undefined,
      });
      expect(pathsOf(back2)).toEqual([
        "005.mp4",
        "006.mp4",
        "007.mp4",
        "008.mp4",
      ]);
      expect(back2.prevCursor).not.toBeNull();

      const back1 = searchCollectionManual(cores, left, {
        limit: 4,
        cursor: back2.prevCursor ?? undefined,
      });
      expect(pathsOf(back1)).toEqual(["003.mp4", "004.mp4"]);
      expect(back1.prevCursor).toBeNull();
    });

    it("pages backward accurately when a filter drops entries", () => {
      const { db, ids } = seedWorkspace(16, (i) => ({
        kind: i % 2 === 0 ? "image" : "video",
      }));
      const cores = [coreTarget("ws1", db)];
      const refs = refsOf("ws1", ids);
      // Videos: 001, 003, 005, 007, 009, 011, 013, 015
      const p1 = searchCollectionManual(cores, refs, {
        kinds: ["video"],
        limit: 3,
      });
      const p2 = searchCollectionManual(cores, refs, {
        kinds: ["video"],
        limit: 3,
        cursor: p1.nextCursor ?? undefined,
      });
      expect(pathsOf(p2)).toEqual(["007.mp4", "009.mp4", "011.mp4"]);

      // Remove 001 (index 0) and 002 (index 1, an image).
      const left = refs.slice(2);
      const back1 = searchCollectionManual(cores, left, {
        kinds: ["video"],
        limit: 3,
        cursor: p2.prevCursor ?? undefined,
      });
      expect(pathsOf(back1)).toEqual(["003.mp4", "005.mp4"]);
      expect(back1.prevCursor).toBeNull();
    });
  });

  it("ignores refs whose workspace is not among the cores", () => {
    const { db, ids } = seedWorkspace(2);
    const cores = [coreTarget("ws1", db)];
    const refs = [
      { workspaceId: "gone", fileId: 999, position: -1 },
      ...refsOf("ws1", ids),
    ];
    expect(pathsOf(searchCollectionManual(cores, refs, {}))).toEqual([
      "001.mp4",
      "002.mp4",
    ]);
  });

  it("returns an empty page for an empty collection", () => {
    const { db } = seedWorkspace(2);
    const res = searchCollectionManual([coreTarget("ws1", db)], [], {});
    expect(res.items).toEqual([]);
    expect(res.nextCursor).toBeNull();
  });

  it("differs from the default sort, which ignores the refs order", () => {
    const { db, ids } = seedWorkspace(4);
    const cores = [coreTarget("ws1", db)];
    const order = [...ids].reverse();
    const manual = pathsOf(
      searchCollectionManual(cores, refsOf("ws1", order), {}),
    );
    const bySort = pathsOf(searchCollection(cores, refsOf("ws1", order), {}));
    expect(manual).toEqual(["004.mp4", "003.mp4", "002.mp4", "001.mp4"]);
    expect(bySort).toEqual(["001.mp4", "002.mp4", "003.mp4", "004.mp4"]);
  });
});

describe("Workspaces.reorderCollectionItems", () => {
  function withCollection(fileIds: number[]) {
    const ws = new Workspaces();
    const collection = ws.addCollection("Mix");
    for (const id of fileIds) ws.addToCollection(collection.id, "ws1", id);
    return { ws, id: collection.id };
  }

  function itemsOf(ws: InstanceType<typeof Workspaces>, id: string): number[] {
    const c = ws.collections().find((x) => x.id === id);
    return (c?.items ?? []).map((i) => i.fileId);
  }

  function placesOf(ws: InstanceType<typeof Workspaces>, id: string) {
    const c = ws.collections().find((x) => x.id === id);
    return (c?.items ?? []).map((i) => [i.fileId, i.position]);
  }

  // What the paging of a collection's own order goes by (searchCollectionManual).
  it("gives each file a place that outlasts the files before it, as stored", () => {
    const { ws, id } = withCollection([1, 2, 3, 4]);
    ws.removeFromCollection(id, "ws1", 1);
    ws.updateCollectionMembership(
      id,
      [
        { workspaceId: "ws1", fileId: 5 },
        { workspaceId: "ws1", fileId: 6 },
      ],
      "add",
    );
    ws.reorderCollectionItems(id, [
      { workspaceId: "ws1", fileId: 5 },
      { workspaceId: "ws1", fileId: 2 },
    ]);
    const places = [
      [5, 1],
      [3, 2],
      [4, 3],
      [2, 4],
      [6, 5],
    ];
    expect(placesOf(ws, id)).toEqual(places);
    expect(placesOf(new Workspaces(), id)).toEqual(places);
  });

  it("adds new files at the end so the existing order survives", () => {
    const { ws, id } = withCollection([1, 2, 3]);
    expect(itemsOf(ws, id)).toEqual([1, 2, 3]);
  });

  it("replaces the order with the one given", () => {
    const { ws, id } = withCollection([1, 2, 3]);
    ws.reorderCollectionItems(id, [
      { workspaceId: "ws1", fileId: 3 },
      { workspaceId: "ws1", fileId: 1 },
      { workspaceId: "ws1", fileId: 2 },
    ]);
    expect(itemsOf(ws, id)).toEqual([3, 1, 2]);
  });

  it("persists the order across a reload", () => {
    const { ws, id } = withCollection([1, 2, 3]);
    ws.reorderCollectionItems(id, [
      { workspaceId: "ws1", fileId: 2 },
      { workspaceId: "ws1", fileId: 3 },
      { workspaceId: "ws1", fileId: 1 },
    ]);
    expect(itemsOf(new Workspaces(), id)).toEqual([2, 3, 1]);
  });

  it("ignores refs the collection does not hold", () => {
    const { ws, id } = withCollection([1, 2]);
    ws.reorderCollectionItems(id, [
      { workspaceId: "ws1", fileId: 99 },
      { workspaceId: "elsewhere", fileId: 1 },
      { workspaceId: "ws1", fileId: 2 },
      { workspaceId: "ws1", fileId: 1 },
    ]);
    expect(itemsOf(ws, id)).toEqual([2, 1]);
    expect(itemsOf(ws, id)).toHaveLength(2);
  });

  it("leaves unlisted items exactly where they are", () => {
    // The renderer can only describe the window it has loaded, so a partial
    // order must not fling the rest of a long collection around.
    const { ws, id } = withCollection([1, 2, 3, 4, 5, 6]);
    ws.reorderCollectionItems(id, [
      { workspaceId: "ws1", fileId: 5 },
      { workspaceId: "ws1", fileId: 3 },
    ]);
    // 3 and 5 swap the two slots they held; 1, 2, 4 and 6 do not budge.
    expect(itemsOf(ws, id)).toEqual([1, 2, 5, 4, 3, 6]);
  });

  it("rearranges a loaded window without disturbing the pages around it", () => {
    const { ws, id } = withCollection([1, 2, 3, 4, 5, 6, 7, 8]);
    // Window = items 4..6, reversed by the user.
    ws.reorderCollectionItems(id, [
      { workspaceId: "ws1", fileId: 6 },
      { workspaceId: "ws1", fileId: 5 },
      { workspaceId: "ws1", fileId: 4 },
    ]);
    expect(itemsOf(ws, id)).toEqual([1, 2, 3, 6, 5, 4, 7, 8]);
  });

  it("never drops items, even for an empty order", () => {
    const { ws, id } = withCollection([1, 2, 3]);
    ws.reorderCollectionItems(id, []);
    expect(itemsOf(ws, id)).toEqual([1, 2, 3]);
  });

  it("ignores a repeated ref rather than duplicating the item", () => {
    const { ws, id } = withCollection([1, 2, 3]);
    ws.reorderCollectionItems(id, [
      { workspaceId: "ws1", fileId: 3 },
      { workspaceId: "ws1", fileId: 3 },
      { workspaceId: "ws1", fileId: 1 },
    ]);
    expect(itemsOf(ws, id)).toEqual([3, 2, 1]);
  });

  it("is a no-op for an unknown collection id", () => {
    const { ws, id } = withCollection([1, 2]);
    ws.reorderCollectionItems("nope", [{ workspaceId: "ws1", fileId: 2 }]);
    expect(itemsOf(ws, id)).toEqual([1, 2]);
  });

  it("bumps updatedAt so the change is visible to callers watching it", () => {
    const { ws, id } = withCollection([1, 2]);
    const before = ws.collections().find((c) => c.id === id)!.updatedAt;
    ws.reorderCollectionItems(id, [
      { workspaceId: "ws1", fileId: 2 },
      { workspaceId: "ws1", fileId: 1 },
    ]);
    const after = ws.collections().find((c) => c.id === id)!.updatedAt;
    expect(after).toBeGreaterThanOrEqual(before);
  });

  it("reorders Watch Later too: the lock guards the collection, not its contents", () => {
    const ws = new Workspaces();
    ws.addToCollection(WATCH_LATER_ID, "ws1", 1);
    ws.addToCollection(WATCH_LATER_ID, "ws1", 2);
    ws.reorderCollectionItems(WATCH_LATER_ID, [
      { workspaceId: "ws1", fileId: 2 },
      { workspaceId: "ws1", fileId: 1 },
    ]);
    expect(itemsOf(ws, WATCH_LATER_ID)).toEqual([2, 1]);
  });

  it("is idempotent when applied twice", () => {
    const { ws, id } = withCollection([1, 2, 3]);
    const order = [
      { workspaceId: "ws1", fileId: 3 },
      { workspaceId: "ws1", fileId: 2 },
      { workspaceId: "ws1", fileId: 1 },
    ];
    ws.reorderCollectionItems(id, order);
    ws.reorderCollectionItems(id, order);
    expect(itemsOf(ws, id)).toEqual([3, 2, 1]);
  });
});

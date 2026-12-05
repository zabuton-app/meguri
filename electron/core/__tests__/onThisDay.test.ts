// The On this day filter (#694): files captured on today's month and day in
// earlier years, widened to the days around it only when nothing in view has
// one.
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Core } from "../index.js";
import type { DB } from "../db.js";
import { searchWorkspaces, type CoreTarget } from "../crossWorkspace.js";
import { dayRangeIn, resolveOnThisDay } from "../onThisDay.js";
import { QueryExecutor } from "../queryExec.js";
import type { SearchQuery } from "../types.js";
import { insertFile, newDb, newSharedDbs } from "./helpers.js";

function target(id: string, db: DB): CoreTarget {
  return { id, core: { db } as Core };
}

/** Unix seconds of a local wall-clock time, so the tests hold in any zone. */
function at(year: number, month: number, day: number, hour = 12): number {
  const d = new Date(year, month - 1, day, hour);
  return Math.floor(d.getTime() / 1000);
}

const TODAY = new Date(2026, 11, 3).getTime(); // 2026-12-03

function seed(db: DB, rootId: number, files: Record<string, number | null>) {
  for (const [relPath, capturedAt] of Object.entries(files)) {
    insertFile(db, rootId, { relPath, capturedAt });
  }
}

const ON_THIS_DAY: SearchQuery = {
  onThisDay: true,
  sort: "captured",
  sortDir: "desc",
};

/** The paths the list shows for `query` with On this day on, as of `today`. */
function listed(
  cores: CoreTarget[],
  query: SearchQuery = ON_THIS_DAY,
  today = TODAY,
): string[] {
  const resolved = resolveOnThisDay(cores, query, today);
  return searchWorkspaces(cores, resolved).items.map((f) => f.relPath);
}

describe("On this day", () => {
  it("lists today's date in earlier years, newest first", () => {
    const { db, rootId } = newDb();
    seed(db, rootId, {
      "2025-a.jpg": at(2025, 12, 3, 9),
      "2025-b.jpg": at(2025, 12, 3, 18),
      "2023.jpg": at(2023, 12, 3, 0),
      // Not today's date, this year, or undated: never listed.
      "2025-next-day.jpg": at(2025, 12, 4),
      "2026-today.jpg": at(2026, 12, 3),
      "undated.jpg": null,
    });
    expect(listed([target("w", db)])).toEqual([
      "2025-b.jpg",
      "2025-a.jpg",
      "2023.jpg",
    ]);
  });

  it("covers the whole local day, midnight to midnight", () => {
    const { db, rootId } = newDb();
    seed(db, rootId, {
      "first.jpg": at(2024, 12, 3, 0),
      "last.jpg": at(2024, 12, 4, 0) - 1,
      "before.jpg": at(2024, 12, 3, 0) - 1,
      "after.jpg": at(2024, 12, 4, 0),
    });
    expect(listed([target("w", db)])).toEqual(["last.jpg", "first.jpg"]);
  });

  it("finds a year far back without one range per year in between", () => {
    const { db, rootId } = newDb();
    seed(db, rootId, {
      "1904.mov": at(1904, 12, 3),
      "1904-spring.mov": at(1904, 4, 1),
      "2020.jpg": at(2020, 12, 3),
    });
    expect(listed([target("w", db)])).toEqual(["2020.jpg", "1904.mov"]);
  });

  it("widens to three days either side only when today's date has nothing", () => {
    const { db, rootId } = newDb();
    seed(db, rootId, {
      "near.jpg": at(2024, 12, 6),
      "edge.jpg": at(2024, 11, 30, 0),
      "too-far.jpg": at(2024, 12, 7, 0),
    });
    expect(listed([target("w", db)])).toEqual(["near.jpg", "edge.jpg"]);

    seed(db, rootId, { "exact.jpg": at(2022, 12, 3) });
    expect(listed([target("w", db)])).toEqual(["exact.jpg"]);
  });

  it("lists nothing when the days around it have nothing either", () => {
    const { db, rootId } = newDb();
    seed(db, rootId, { "summer.jpg": at(2024, 7, 1), "undated.jpg": null });
    expect(listed([target("w", db)])).toEqual([]);
  });

  it("widens for every workspace in view or for none", () => {
    const a = newDb();
    const b = newDb();
    seed(a.db, a.rootId, { "a-exact.jpg": at(2023, 12, 3) });
    seed(b.db, b.rootId, { "b-near.jpg": at(2024, 12, 5) });
    const both = [target("a", a.db), target("b", b.db)];
    // One workspace has today's date, so neither widens.
    expect(listed(both)).toEqual(["a-exact.jpg"]);
    // Alone, the other one has nothing on the day and widens.
    expect(listed([target("b", b.db)])).toEqual(["b-near.jpg"]);
  });

  it("decides on the capture date alone, then applies the other filters", () => {
    const { db, rootId } = newDb();
    insertFile(db, rootId, {
      relPath: "exact.mp4",
      kind: "video",
      capturedAt: at(2024, 12, 3),
    });
    insertFile(db, rootId, {
      relPath: "near.jpg",
      kind: "image",
      capturedAt: at(2024, 12, 4),
    });
    expect(
      listed([target("w", db)], { ...ON_THIS_DAY, kinds: ["image"] }),
    ).toEqual([]);
    expect(
      listed([target("w", db)], { ...ON_THIS_DAY, kinds: ["video"] }),
    ).toEqual(["exact.mp4"]);
  });

  it("leaves deleted files out, and out of the decision to widen", () => {
    const { db, rootId } = newDb();
    seed(db, rootId, {
      "gone.jpg": at(2024, 12, 3),
      "near.jpg": at(2024, 12, 2),
      "summer.jpg": at(2024, 7, 1),
    });
    db.prepare(
      "UPDATE files SET deleted_at = 1 WHERE rel_path = 'gone.jpg'",
    ).run();
    expect(listed([target("w", db)])).toEqual(["near.jpg"]);
  });

  it("widens across New Year into the neighbouring years", () => {
    const { db, rootId } = newDb();
    seed(db, rootId, {
      // Today is December 30th: the range of 2024 runs into January 2025.
      "jan-2025.jpg": at(2025, 1, 1),
      // The range of 2022 runs into 2023, which has no capture of its own.
      "jan-2023.jpg": at(2023, 1, 2),
      "jan-2023-later.jpg": at(2023, 1, 5),
    });
    expect(
      listed([target("w", db)], ON_THIS_DAY, new Date(2026, 11, 30).getTime()),
    ).toEqual(["jan-2025.jpg", "jan-2023.jpg"]);
  });

  it("skips February 29th in other years until it widens", () => {
    const { db, rootId } = newDb();
    seed(db, rootId, {
      "mar-1.jpg": at(2023, 3, 1),
      "may.jpg": at(2023, 5, 1),
    });
    const leapDay = new Date(2028, 1, 29).getTime();
    expect(dayRangeIn(new Date(leapDay), 2023, 0)).toBeNull();
    expect(listed([target("w", db)], ON_THIS_DAY, leapDay)).toEqual([
      "mar-1.jpg",
    ]);
  });

  it("pages through the matches like any other list", () => {
    const { db, rootId } = newDb();
    for (let year = 2000; year < 2026; year++) {
      seed(db, rootId, {
        [`${year}.jpg`]: at(year, 12, 3),
        [`${year}-later.jpg`]: at(year, 12, 10),
      });
    }
    const cores = [target("w", db)];
    const seen: string[] = [];
    let query: SearchQuery = { ...ON_THIS_DAY, limit: 10 };
    for (;;) {
      const page = searchWorkspaces(
        cores,
        resolveOnThisDay(cores, query, TODAY),
      );
      seen.push(...page.items.map((f) => f.relPath));
      if (page.nextCursor == null) break;
      query = { ...query, cursor: page.nextCursor };
    }
    expect(seen).toHaveLength(26);
    expect(seen[0]).toBe("2025.jpg");
    expect(seen.at(-1)).toBe("2000.jpg");
  });
});

describe("On this day through the query executor", () => {
  let cleanup: (() => void) | null = null;
  afterEach(() => {
    cleanup?.();
    cleanup = null;
  });

  it("settles the window across the workspaces of the All view", () => {
    const shared = newSharedDbs(2);
    cleanup = shared.cleanup;
    const today = new Date();
    const year = today.getFullYear() - 2;
    const exact = new Date(year, today.getMonth(), today.getDate(), 12);
    const near = new Date(year, today.getMonth(), today.getDate() + 2, 12);
    const [a, b] = shared.dbs;
    insertFile(a.db, a.rootId, {
      relPath: "exact.jpg",
      root: a.root,
      capturedAt: Math.floor(exact.getTime() / 1000),
    });
    insertFile(b.db, b.rootId, {
      relPath: "near.jpg",
      root: b.root,
      capturedAt: Math.floor(near.getTime() / 1000),
    });
    const dir = path.dirname(shared.libraryPath);
    const targets = ["ws0", "ws1"].map((id) => ({
      id,
      dbPath: path.join(dir, `${id}.sqlite`),
      libraryPath: shared.libraryPath,
    }));
    const exec = new QueryExecutor();
    try {
      const all = exec.run({ kind: "search", targets, query: ON_THIS_DAY });
      expect("items" in all && all.items.map((f) => f.relPath)).toEqual([
        "exact.jpg",
      ]);
      const alone = exec.run({
        kind: "search",
        targets: [targets[1]],
        query: ON_THIS_DAY,
      });
      expect("items" in alone && alone.items.map((f) => f.relPath)).toEqual([
        "near.jpg",
      ]);
    } finally {
      exec.closeAll();
    }
  });
});

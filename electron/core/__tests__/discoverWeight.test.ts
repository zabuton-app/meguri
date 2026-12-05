// Discovery's weighted pick (#770): the factors and reasons, and the odds the
// sampler gives them, checked with a seeded random source.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DB } from "../db.js";
import { nowUnix } from "../db.js";
import {
  discoverWeight,
  recentWeight,
  type DiscoverMeta,
} from "../discoverWeight.js";
import { metaKeyOf } from "../tags.js";
import { randomFiles, recordAccess, setFavorite } from "../queries.js";
import { insertFile, newDb, seeded } from "./helpers.js";

const DAY = 86_400;
const NOW = 1_800_000_000;

function meta(over: Partial<DiscoverMeta>): DiscoverMeta {
  return {
    lastAccessedAt: null,
    rating: null,
    favorite: null,
    shown: false,
    ...over,
  };
}

describe("discoverWeight", () => {
  it("raises a file that was never opened, with that as the reason", () => {
    expect(discoverWeight(meta({}), NOW)).toEqual({
      weight: 1.5,
      reason: { kind: "neverOpened" },
    });
  });

  it("lowers a file opened just now, rising to 1 at 30 days, with no reason", () => {
    const now = discoverWeight(meta({ lastAccessedAt: NOW }), NOW);
    expect(now.weight).toBeCloseTo(0.3);
    expect(now.reason).toBeNull();
    const half = discoverWeight(meta({ lastAccessedAt: NOW - 15 * DAY }), NOW);
    expect(half.weight).toBeCloseTo(0.65);
    expect(half.reason).toBeNull();
  });

  it("raises a file not opened for long, up to 1.5 at a year, and says how long", () => {
    const eight = discoverWeight(
      meta({ lastAccessedAt: NOW - 245 * DAY }),
      NOW,
    );
    expect(eight.weight).toBeGreaterThan(1.2);
    expect(eight.weight).toBeLessThan(1.5);
    expect(eight.reason).toEqual({ kind: "notOpened", months: 8 });
    const old = discoverWeight(meta({ lastAccessedAt: NOW - 800 * DAY }), NOW);
    expect(old.weight).toBeCloseTo(1.5);
    expect(old.reason).toEqual({ kind: "notOpened", months: 26 });
  });

  it("raises a favorite or a 4+ rating, as the reason when it weighs most", () => {
    // 60 days: the long-unopened factor is still below the favorite's 1.2.
    const stale = discoverWeight(
      meta({ lastAccessedAt: NOW - 60 * DAY, favorite: 1 }),
      NOW,
    );
    expect(stale.reason).toEqual({ kind: "staleFavorite" });
    const rated = discoverWeight(
      meta({ lastAccessedAt: NOW - 60 * DAY, rating: 4 }),
      NOW,
    );
    expect(rated.reason).toEqual({ kind: "staleFavorite" });
    // Opened this week: the favorite still raises it, but it is not stale.
    const recent = discoverWeight(
      meta({ lastAccessedAt: NOW - 2 * DAY, favorite: 1 }),
      NOW,
    );
    expect(recent.reason).toEqual({ kind: "favorite" });
    expect(recent.weight).toBeLessThan(1.2);
    // Never opened outweighs the favorite.
    expect(discoverWeight(meta({ favorite: 1 }), NOW)).toEqual({
      weight: 1.5 * 1.2,
      reason: { kind: "neverOpened" },
    });
  });

  it("lowers a file already shown this session without hiding the reason", () => {
    expect(discoverWeight(meta({ shown: true }), NOW)).toEqual({
      weight: 1.5 * 0.2,
      reason: { kind: "neverOpened" },
    });
  });
});

describe("recentWeight", () => {
  it("gives every recent file the same odds and says how many days ago it was opened", () => {
    expect(recentWeight(meta({ lastAccessedAt: NOW - 60 }), NOW)).toEqual({
      weight: 1,
      reason: { kind: "opened", days: 0 },
    });
    expect(
      recentWeight(meta({ lastAccessedAt: NOW - 3.5 * DAY, favorite: 1 }), NOW),
    ).toEqual({ weight: 1, reason: { kind: "opened", days: 3 } });
  });

  it("lowers a file already shown this session", () => {
    const { weight } = recentWeight(
      meta({ lastAccessedAt: NOW - DAY, shown: true }),
      NOW,
    );
    expect(weight).toBeLessThan(1);
    expect(weight).toBeGreaterThan(0);
  });
});

describe("randomFiles weighting", () => {
  let db: DB;
  let rootId: number;
  beforeEach(() => {
    ({ db, rootId } = newDb());
  });
  afterEach(() => db.close());

  /** How often each file comes first over `n` single picks. */
  function tally(
    n: number,
    opts: {
      shown?: Set<number>;
      order?: "forgotten" | "random" | "recent";
    } = {},
  ): Map<number, number> {
    const random = seeded(42);
    const now = nowUnix();
    const counts = new Map<number, number>();
    for (let i = 0; i < n; i++) {
      const [row] = randomFiles(db, { limit: 1 }, { ...opts, random, now });
      counts.set(row.id, (counts.get(row.id) ?? 0) + 1);
    }
    return counts;
  }

  it("stays uniform over a library with no history", () => {
    const ids = Array.from({ length: 5 }, (_, i) =>
      insertFile(db, rootId, { relPath: `v${i}.mp4` }),
    );
    const n = 5000;
    const counts = tally(n);
    for (const id of ids) {
      expect(counts.get(id) ?? 0).toBeGreaterThan((n / 5) * 0.85);
      expect(counts.get(id) ?? 0).toBeLessThan((n / 5) * 1.15);
    }
  });

  it("picks a file opened today clearly less often than an untouched one", () => {
    const today = insertFile(db, rootId, { relPath: "today.mp4" });
    const untouched = insertFile(db, rootId, { relPath: "untouched.mp4" });
    recordAccess(db, today);
    const n = 3000;
    const counts = tally(n);
    // Expected share 0.3 / (0.3 + 1.5) = 1/6; uniform would be 1/2.
    expect(counts.get(today) ?? 0).toBeLessThan(n * 0.22);
    expect(counts.get(today) ?? 0).toBeGreaterThan(n * 0.11);
    expect(counts.get(untouched) ?? 0).toBeGreaterThan(n * 0.78);
  });

  it("picks a file already shown this session less often, but still picks it", () => {
    const shown = insertFile(db, rootId, { relPath: "shown.mp4" });
    insertFile(db, rootId, { relPath: "fresh.mp4" });
    const n = 3000;
    const counts = tally(n, { shown: new Set([shown]) });
    // Expected share 0.2 / 1.2 = 1/6.
    expect(counts.get(shown) ?? 0).toBeLessThan(n * 0.22);
    expect(counts.get(shown) ?? 0).toBeGreaterThan(n * 0.11);
  });

  it("returns each pick's reason, and none for a pick no factor raised", () => {
    const never = insertFile(db, rootId, { relPath: "never.mp4" });
    const today = insertFile(db, rootId, { relPath: "today.mp4" });
    const fav = insertFile(db, rootId, { relPath: "fav.mp4" });
    recordAccess(db, today);
    recordAccess(db, fav);
    setFavorite(db, fav, true);
    const rows = randomFiles(db, { limit: 10 });
    const reasonOf = (id: number) =>
      rows.find((r) => r.id === id)?.discoverReason;
    expect(reasonOf(never)).toEqual({ kind: "neverOpened" });
    expect(reasonOf(today)).toBeUndefined();
    expect(reasonOf(fav)).toEqual({ kind: "favorite" });
  });

  it("draws uniformly with no reasons in the random order, history and shown alike", () => {
    const today = insertFile(db, rootId, { relPath: "today.mp4" });
    const untouched = insertFile(db, rootId, { relPath: "untouched.mp4" });
    recordAccess(db, today);
    const n = 3000;
    const counts = tally(n, { order: "random", shown: new Set([today]) });
    // Weighted, today would get 0.3 × 0.2 / (0.06 + 1.5) ≈ 4%; plain is 1/2.
    expect(counts.get(today) ?? 0).toBeGreaterThan(n * 0.42);
    expect(counts.get(untouched) ?? 0).toBeGreaterThan(n * 0.42);
    const rows = randomFiles(db, { limit: 10 }, { order: "random" });
    expect(rows.map((r) => r.discoverReason)).toEqual([undefined, undefined]);
  });

  it("keeps the query filters", () => {
    for (let i = 0; i < 5; i++)
      insertFile(db, rootId, { relPath: `v${i}.mp4`, kind: "video" });
    const img = insertFile(db, rootId, { relPath: "p.jpg", kind: "image" });
    recordAccess(db, img);
    const out = randomFiles(db, { kinds: ["image"], limit: 10 });
    expect(out.map((f) => f.id)).toEqual([img]);
  });

  describe("the recent order (#889)", () => {
    /** Mark `id` as last opened `days` ago. */
    function openedDaysAgo(id: number, days: number) {
      recordAccess(db, id);
      db.prepare(
        "UPDATE file_meta SET last_accessed_at = ? WHERE meta_key = ?",
      ).run(nowUnix() - days * DAY, metaKeyOf(db, id));
    }

    it("draws only files opened within 30 days, evenly, with when they were opened", () => {
      const today = insertFile(db, rootId, { relPath: "today.mp4" });
      const week = insertFile(db, rootId, { relPath: "week.mp4" });
      const old = insertFile(db, rootId, { relPath: "old.mp4" });
      insertFile(db, rootId, { relPath: "never.mp4" });
      openedDaysAgo(today, 0);
      openedDaysAgo(week, 7);
      openedDaysAgo(old, 31);

      const rows = randomFiles(db, { limit: 10 }, { order: "recent" });
      expect(rows.map((r) => r.id).sort()).toEqual([today, week].sort());
      const reasonOf = (id: number) =>
        rows.find((r) => r.id === id)?.discoverReason;
      expect(reasonOf(today)).toEqual({ kind: "opened", days: 0 });
      expect(reasonOf(week)).toEqual({ kind: "opened", days: 7 });

      const n = 2000;
      const counts = tally(n, { order: "recent" });
      expect(counts.get(today) ?? 0).toBeGreaterThan(n * 0.42);
      expect(counts.get(week) ?? 0).toBeGreaterThan(n * 0.42);
    });

    it("comes back empty when nothing was opened within 30 days", () => {
      const old = insertFile(db, rootId, { relPath: "old.mp4" });
      insertFile(db, rootId, { relPath: "never.mp4" });
      openedDaysAgo(old, 45);
      expect(randomFiles(db, { limit: 10 }, { order: "recent" })).toEqual([]);
    });

    it("keeps the query filters", () => {
      const video = insertFile(db, rootId, { relPath: "v.mp4", kind: "video" });
      const img = insertFile(db, rootId, { relPath: "p.jpg", kind: "image" });
      openedDaysAgo(video, 1);
      openedDaysAgo(img, 1);
      const out = randomFiles(
        db,
        { kinds: ["image"], limit: 10 },
        { order: "recent" },
      );
      expect(out.map((f) => f.id)).toEqual([img]);
    });
  });
});

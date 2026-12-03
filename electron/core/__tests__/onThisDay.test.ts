// "On this day" (#694): the files captured on today's month and day in
// earlier years, widened to the days around it only when that finds nothing.
import { describe, expect, it } from "vitest";
import type { Core } from "../index.js";
import type { DB } from "../db.js";
import type { CoreTarget } from "../crossWorkspace.js";
import { buildOnThisDay, dayRangeIn } from "../onThisDay.js";
import { QueryExecutor } from "../queryExec.js";
import { ON_THIS_DAY_MAX_PER_YEAR } from "../../../shared/ipc/onThisDay.js";
import { insertFile, newDb } from "./helpers.js";

function target(id: string, db: DB): CoreTarget {
  return { id, core: { db } as Core };
}

/** Unix seconds of a local wall-clock time, so the tests hold in any zone. */
function at(year: number, month: number, day: number, hour = 12): number {
  const d = new Date(year, month - 1, day, hour);
  return Math.floor(d.getTime() / 1000);
}

const TODAY = new Date(2026, 11, 3); // 2026-12-03

function seed(db: DB, rootId: number, files: Record<string, number | null>) {
  for (const [relPath, capturedAt] of Object.entries(files)) {
    insertFile(db, rootId, { relPath, capturedAt });
  }
}

function summary(cores: CoreTarget[], today = TODAY) {
  const { spread, years } = buildOnThisDay(cores, today);
  return {
    spread,
    years: years.map((y) => ({
      year: y.year,
      total: y.total,
      files: y.files.map((f) => f.relPath),
    })),
  };
}

describe("buildOnThisDay", () => {
  it("lists today's date in earlier years, newest year first", () => {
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
    expect(summary([target("w", db)])).toEqual({
      spread: 0,
      years: [
        { year: 2025, total: 2, files: ["2025-b.jpg", "2025-a.jpg"] },
        { year: 2023, total: 1, files: ["2023.jpg"] },
      ],
    });
  });

  it("covers the whole local day, midnight to midnight", () => {
    const { db, rootId } = newDb();
    seed(db, rootId, {
      "first.jpg": at(2024, 12, 3, 0),
      "last.jpg": at(2024, 12, 4, 0) - 1,
      "before.jpg": at(2024, 12, 3, 0) - 1,
      "after.jpg": at(2024, 12, 4, 0),
    });
    expect(summary([target("w", db)]).years[0].files).toEqual([
      "last.jpg",
      "first.jpg",
    ]);
  });

  it("widens to three days either side only when today's date has nothing", () => {
    const { db, rootId } = newDb();
    seed(db, rootId, {
      "near.jpg": at(2024, 12, 6),
      "far.jpg": at(2024, 12, 7),
      "before.jpg": at(2022, 11, 30),
    });
    expect(summary([target("w", db)])).toEqual({
      spread: 3,
      years: [
        { year: 2024, total: 1, files: ["near.jpg"] },
        { year: 2022, total: 1, files: ["before.jpg"] },
      ],
    });

    insertFile(db, rootId, {
      relPath: "exact.jpg",
      capturedAt: at(2020, 12, 3),
    });
    expect(summary([target("w", db)])).toEqual({
      spread: 0,
      years: [{ year: 2020, total: 1, files: ["exact.jpg"] }],
    });
  });

  it("is empty when even the wider window finds nothing", () => {
    const { db, rootId } = newDb();
    seed(db, rootId, { "june.jpg": at(2024, 6, 1), "undated.jpg": null });
    expect(summary([target("w", db)])).toEqual({ spread: 0, years: [] });
  });

  it("merges every workspace into one list per year", () => {
    const a = newDb();
    const b = newDb();
    seed(a.db, a.rootId, { "a.jpg": at(2025, 12, 3, 8) });
    seed(b.db, b.rootId, { "b.jpg": at(2025, 12, 3, 20) });
    const { years } = buildOnThisDay(
      [target("wa", a.db), target("wb", b.db)],
      TODAY,
    );
    expect(years).toHaveLength(1);
    expect(years[0].total).toBe(2);
    expect(years[0].files.map((f) => [f.workspaceId, f.relPath])).toEqual([
      ["wb", "b.jpg"],
      ["wa", "a.jpg"],
    ]);
  });

  it("lists at most the cap per year and counts the rest", () => {
    const { db, rootId } = newDb();
    for (let i = 0; i < ON_THIS_DAY_MAX_PER_YEAR + 5; i++) {
      insertFile(db, rootId, {
        relPath: `${i}.jpg`,
        capturedAt: at(2025, 12, 3, 0) + i,
      });
    }
    const [year] = buildOnThisDay([target("w", db)], TODAY).years;
    expect(year.total).toBe(ON_THIS_DAY_MAX_PER_YEAR + 5);
    expect(year.files).toHaveLength(ON_THIS_DAY_MAX_PER_YEAR);
    expect(year.files[0].relPath).toBe(`${ON_THIS_DAY_MAX_PER_YEAR + 4}.jpg`);
  });

  it("leaves deleted files out", () => {
    const { db, rootId } = newDb();
    const id = insertFile(db, rootId, {
      relPath: "gone.jpg",
      capturedAt: at(2025, 12, 3),
    });
    db.prepare("UPDATE files SET deleted_at = 1 WHERE id = ?").run(id);
    expect(summary([target("w", db)]).years).toEqual([]);
  });

  it("runs through the query executor", () => {
    const { db, rootId } = newDb();
    seed(db, rootId, { "x.jpg": at(2025, 12, 3) });
    // The executor opens its own handles from paths; reuse the in-memory DB
    // by stubbing that step.
    const exec = new QueryExecutor();
    (exec as unknown as { cores: () => CoreTarget[] }).cores = () => [
      target("w", db),
    ];
    const result = exec.run({
      kind: "onThisDay",
      targets: [],
      today: "2026-12-03",
    });
    expect(result).toMatchObject({
      spread: 0,
      years: [{ year: 2025, total: 1 }],
    });
  });
});

describe("dayRangeIn", () => {
  it("skips February 29th in a year without one, but widens around it", () => {
    const leapDay = new Date(2028, 1, 29);
    expect(dayRangeIn(leapDay, 2027, 0)).toBeNull();
    expect(dayRangeIn(leapDay, 2027, 3)).toEqual([
      at(2027, 2, 26, 0),
      at(2027, 3, 5, 0) - 1,
    ]);
    expect(dayRangeIn(leapDay, 2024, 0)).toEqual([
      at(2024, 2, 29, 0),
      at(2024, 3, 1, 0) - 1,
    ]);
  });

  it("crosses into the year before around New Year", () => {
    expect(dayRangeIn(new Date(2026, 0, 1), 2025, 3)).toEqual([
      at(2024, 12, 29, 0),
      at(2025, 1, 5, 0) - 1,
    ]);
  });
});

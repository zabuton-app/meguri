// The On this day filter (#694): files captured on today's month and day in
// an earlier year, read in local time; when no workspace in view has one,
// the days three either side of it instead.
//
// Each year is its own range of captured_at, so idx_files_captured finds the
// files without an index on the month and day.
import type { DB } from "./db.js";
import type { CoreTarget } from "./crossWorkspace.js";
import type { SearchQuery } from "./types.js";

/** How many days either side of today the filter widens to. */
export const ON_THIS_DAY_WIDEN_DAYS = 3;

/**
 * The days the filter looks at: today (Unix ms, read for its local date) and
 * how many days either side of it. Settled once per request for every
 * workspace in view (resolveOnThisDay), so they widen together and a request
 * that runs past midnight keeps one date.
 */
export interface OnThisDayWindow {
  today: number;
  spread: number;
}

/** A query whose `onThisDay` has been settled by resolveOnThisDay. */
export type OnThisDayQuery = SearchQuery & {
  onThisDayWindow?: OnThisDayWindow;
};

/** Local midnight of a date, built with setFullYear so a year below 100 is
 *  not read as 19xx; a day past the month's end rolls over as Date does. */
function midnight(year: number, month: number, day: number): Date {
  const date = new Date(0);
  date.setFullYear(year, month, day);
  date.setHours(0, 0, 0, 0);
  return date;
}

/**
 * The Unix seconds (both ends included) of `today`'s month and day in `year`,
 * `spread` days either side; null when the day does not exist in that year
 * (February 29th outside a leap year), which the widened range still covers.
 */
export function dayRangeIn(
  today: Date,
  year: number,
  spread: number,
): [from: number, to: number] | null {
  const month = today.getMonth();
  const day = today.getDate();
  if (spread === 0 && midnight(year, month, day).getMonth() !== month) {
    return null;
  }
  const start = midnight(year, month, day - spread);
  const end = midnight(year, month, day + spread + 1);
  return [
    Math.floor(start.getTime() / 1000),
    Math.floor(end.getTime() / 1000) - 1,
  ];
}

/** The local year of the first capture at or after `from`, if any. */
function nextCaptureYear(db: DB, from: number): number | null {
  const ts = db
    .prepare("SELECT MIN(captured_at) FROM files WHERE captured_at >= ?")
    .pluck()
    .get(from) as number | null;
  return ts == null ? null : new Date(ts * 1000).getFullYear();
}

/**
 * The ranges of `window` in each earlier year that has a capture in this DB,
 * oldest first. The years are found by seeking idx_files_captured from one
 * year to the next, so a stray old date adds one range, not one per year
 * since. Deleted rows count too: they only add a range that finds nothing.
 */
export function onThisDayRanges(
  db: DB,
  window: OnThisDayWindow,
): [from: number, to: number][] {
  const today = new Date(window.today);
  const thisYear = today.getFullYear();
  const years = new Set<number>();
  let year = nextCaptureYear(db, Number.MIN_SAFE_INTEGER);
  while (year != null && year < thisYear) {
    years.add(year);
    // Near New Year a widened range crosses into the year before or after
    // its own, so a capture there can belong to either neighbour's range.
    if (window.spread > 0) {
      years.add(year - 1);
      if (year + 1 < thisYear) years.add(year + 1);
    }
    year = nextCaptureYear(db, midnight(year + 1, 0, 1).getTime() / 1000);
  }
  const ranges: [number, number][] = [];
  for (const y of [...years].sort((a, b) => a - b)) {
    const range = dayRangeIn(today, y, window.spread);
    if (range) ranges.push(range);
  }
  return ranges;
}

/**
 * The SQL condition (and its args) for captured_at inside any of `ranges`.
 * An IN over a subquery rather than the ranges tested on `f`: in the outer
 * query the planner walks every live row (idx_files_alive) and tests each,
 * while the subquery reads only the ranges from idx_files_captured.
 */
export function capturedInRanges(
  ranges: [number, number][],
  args: unknown[],
): string {
  if (ranges.length === 0) return "0";
  for (const [from, to] of ranges) args.push(from, to);
  const within = ranges.map(() => "captured_at BETWEEN ? AND ?").join(" OR ");
  return `f.id IN (SELECT id FROM files WHERE ${within})`;
}

function capturedOnThisDay(db: DB, window: OnThisDayWindow): boolean {
  const args: unknown[] = [];
  const cond = capturedInRanges(onThisDayRanges(db, window), args);
  return (
    db
      .prepare(
        `SELECT 1 FROM files f WHERE f.deleted_at IS NULL AND ${cond} LIMIT 1`,
      )
      .get(...args) !== undefined
  );
}

/**
 * Settle the window of a query that asks for On this day: today's date when
 * any workspace in view has a file captured on it in an earlier year, else
 * the days around it. Only the capture date decides, not the query's other
 * conditions, so the days do not shift as the user narrows the list.
 */
export function resolveOnThisDay(
  cores: CoreTarget[],
  query: SearchQuery,
  now: number = Date.now(),
): OnThisDayQuery {
  if (!query.onThisDay) return query;
  const exact = { today: now, spread: 0 };
  const hit = cores.some(({ core }) => capturedOnThisDay(core.db, exact));
  return {
    ...query,
    onThisDayWindow: hit
      ? exact
      : { today: now, spread: ON_THIS_DAY_WIDEN_DAYS },
  };
}

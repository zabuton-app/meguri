// Builds "On this day" over one or more workspaces: for each earlier year,
// the files captured on today's month and day — or, when no year has any,
// on the days around it — merged across the workspaces (#694).
import {
  ON_THIS_DAY_MAX_PER_YEAR,
  ON_THIS_DAY_WIDEN_DAYS,
  type OnThisDay,
  type OnThisDayYear,
} from "../../shared/ipc/onThisDay.js";
import type { CoreTarget } from "./crossWorkspace.js";
import { filesCapturedBetween, oldestCaptureYear } from "./queries.js";
import type { FileRow } from "./types.js";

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

function byCaptureDesc(a: FileRow, b: FileRow): number {
  return (
    (b.capturedAt ?? 0) - (a.capturedAt ?? 0) ||
    (a.workspaceId < b.workspaceId
      ? -1
      : a.workspaceId > b.workspaceId
        ? 1
        : 0) ||
    a.id - b.id
  );
}

function yearsFor(
  cores: CoreTarget[],
  today: Date,
  oldest: number,
  spread: number,
): OnThisDayYear[] {
  const years: OnThisDayYear[] = [];
  for (let year = today.getFullYear() - 1; year >= oldest; year--) {
    const range = dayRangeIn(today, year, spread);
    if (!range) continue;
    let total = 0;
    const files: FileRow[] = [];
    for (const { id, core } of cores) {
      const found = filesCapturedBetween(
        core.db,
        range[0],
        range[1],
        ON_THIS_DAY_MAX_PER_YEAR,
      );
      total += found.total;
      for (const file of found.files) files.push({ ...file, workspaceId: id });
    }
    if (total === 0) continue;
    files.sort(byCaptureDesc);
    years.push({
      year,
      total,
      files: files.slice(0, ON_THIS_DAY_MAX_PER_YEAR),
    });
  }
  return years;
}

export function buildOnThisDay(cores: CoreTarget[], today: Date): OnThisDay {
  let oldest: number | null = null;
  for (const { core } of cores) {
    const year = oldestCaptureYear(core.db);
    if (year != null && (oldest == null || year < oldest)) oldest = year;
  }
  if (oldest == null) return { spread: 0, years: [] };
  for (const spread of [0, ON_THIS_DAY_WIDEN_DAYS]) {
    const years = yearsFor(cores, today, oldest, spread);
    if (years.length > 0) return { spread, years };
  }
  return { spread: 0, years: [] };
}

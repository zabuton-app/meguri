// "On this day" payload types and shared constants: the files captured on
// today's month and day in earlier years (#694).
import type { FileRow } from "./schema.js";

/**
 * Days either side of today the view widens to when nothing was captured on
 * today's date itself in any earlier year.
 */
export const ON_THIS_DAY_WIDEN_DAYS = 3;

/** Files listed per year at most; `total` counts the rest. */
export const ON_THIS_DAY_MAX_PER_YEAR = 100;

/** One earlier year's files, newest capture first. */
export interface OnThisDayYear {
  /** The year whose today's date (or the days around it) the files are on. */
  year: number;
  /** Files on it, across every workspace; `files` holds the first of them. */
  total: number;
  files: FileRow[];
}

export interface OnThisDay {
  /** 0 when the files are on today's date, else ON_THIS_DAY_WIDEN_DAYS. */
  spread: number;
  /** Newest year first; empty when there is nothing to show. */
  years: OnThisDayYear[];
}

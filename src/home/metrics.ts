// The sizes of Home's grid, in pixels.
import { HOME_COLUMNS } from "@shared/ipc/schema";

export const COLUMN_GAP = 16;
export const ROW_HEIGHT = 234;
export const ROW_GAP = 16;
/** Around what is in a module (p-3). */
const PADDING = 12;
/** A module's heading, above the view's box. */
export const HEADER_HEIGHT = 36;
/** Below this the modules stack in one column, in reading order. */
export const STACK_BELOW = 900;

export const outerHeight = (rows: number) =>
  ROW_HEIGHT * rows + ROW_GAP * (rows - 1);

/** What a module leaves for its view. */
export const boxHeight = (rows: number) =>
  outerHeight(rows) - HEADER_HEIGHT - 2 * PADDING;
export const boxWidth = (outer: number) => outer - 2 * PADDING;

export function outerWidth(columns: number, width: number): number {
  const column = (width - COLUMN_GAP * (HOME_COLUMNS - 1)) / HOME_COLUMNS;
  return column * columns + COLUMN_GAP * (columns - 1);
}

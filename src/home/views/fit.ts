// How many files a view has room for. Home fills its modules' boxes rather
// than scrolling them (the carousel aside).

/** Between cards, in pixels (gap-3). */
export const GRID_GAP = 12;
const MIN_CARD_WIDTH = 180;
const MIN_CARD_HEIGHT = 150;

/** Between the rows of a list (gap-y-1.5). */
const LIST_GAP = 6;
const MIN_ROW_WIDTH = 400;
export type ListSize = "small" | "medium" | "large";
/** Four, three and two rows in a module one row tall. */
const MIN_ROW_HEIGHT: Record<ListSize, number> = {
  small: 36,
  medium: 54,
  large: 84,
};

/** About the size of a tile on the wall; the rows are filled to fit. */
const TILE_WIDTH = 300;
const TILE_HEIGHT = 200;

/** The rows a wall of this height is divided into. */
export function wallRowCount(height: number): number {
  return Math.max(1, Math.round(height / TILE_HEIGHT));
}

/** How many files each row of the wall holds. Neighboring rows differ by one,
 *  so their edges do not line up into columns. */
export function wallRows(
  count: number,
  width: number,
  height: number,
): number[] {
  const rowCount = wallRowCount(height);
  const perRow = Math.max(1, Math.round(width / TILE_WIDTH));
  const rows: number[] = [];
  let left = count;
  for (let j = 0; j < rowCount && left > 0; j++) {
    const size = Math.min(left, perRow + (j % 2));
    rows.push(size);
    left -= size;
  }
  return rows;
}

/** How many of a size fit whole, one at least. */
const fit = (space: number, size: number, gap: number) =>
  Math.max(1, Math.floor((space + gap) / (size + gap)));

export const gridFit = (width: number, height: number) => ({
  columns: fit(width, MIN_CARD_WIDTH, GRID_GAP),
  rows: fit(height, MIN_CARD_HEIGHT, GRID_GAP),
});

export const listFit = (width: number, height: number, size: ListSize) => ({
  columns: fit(width, MIN_ROW_WIDTH, GRID_GAP),
  rows: fit(height, MIN_ROW_HEIGHT[size], LIST_GAP),
});

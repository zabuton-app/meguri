// Pictures of mixed widths, filling the box.
import { mediaSortId } from "@/lib/mediaSortId";
import type { HomeViewProps } from "./types";
import { GRID_GAP, wallRowCount, wallRows } from "./fit";

/** How tiles share the width of their row, over and over. */
const WEIGHTS = [1.8, 1, 1.5, 1.2, 1.1, 1.7, 0.8, 1.3, 1.5, 1.5, 1.3, 1.9];
/** So that a few files do not stretch across the wall. */
const MAX_ASPECT = 2.4;

export function PhotoWallView({
  files,
  width,
  height,
  renderCard,
}: HomeViewProps) {
  // As many rows as the box is tall enough for, even when the files fill
  // fewer: a tile does not grow because there is little to show.
  const rowHeight = (height + GRID_GAP) / wallRowCount(height) - GRID_GAP;
  const sizes = wallRows(files.length, width, height);
  const rows = sizes.map((size, j) => {
    const start = sizes.slice(0, j).reduce((sum, n) => sum + n, 0);
    return { start, files: files.slice(start, start + size) };
  });
  return (
    <div className="flex h-full flex-col gap-3">
      {rows.map((row) => (
        <div
          key={row.start}
          className="flex gap-3"
          style={{ height: rowHeight }}
        >
          {row.files.map((file, i) => (
            <div
              key={mediaSortId(file)}
              className="h-full min-w-0"
              style={{
                flex: `${WEIGHTS[(row.start + i) % WEIGHTS.length]} 1 0`,
                maxWidth: rowHeight * MAX_ASPECT,
              }}
            >
              {renderCard(file, "overlay")}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

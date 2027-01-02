// Rows with a small picture, as many as fit the box. A wide box has several
// columns of them, each read from top to bottom.
import { mediaSortId } from "@/lib/mediaSortId";
import type { HomeViewProps } from "./types";
import { listFit } from "./fit";

export function ListView({ files, width, height, renderCard }: HomeViewProps) {
  const { columns, rows } = listFit(width, height);
  return (
    <div
      className="grid h-full grid-flow-col gap-x-3 gap-y-1.5"
      style={{
        gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
        gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
      }}
    >
      {files.slice(0, columns * rows).map((file) => (
        <div key={mediaSortId(file)} className="min-h-0 min-w-0">
          {renderCard(file, "row")}
        </div>
      ))}
    </div>
  );
}

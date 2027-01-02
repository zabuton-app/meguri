// Equal cards, as many as fit the box.
import { mediaSortId } from "@/lib/mediaSortId";
import type { HomeViewProps } from "./types";
import { gridFit } from "./fit";

export function GridView({ files, width, height, renderCard }: HomeViewProps) {
  const { columns, rows } = gridFit(width, height);
  return (
    <div
      className="grid h-full gap-3"
      style={{
        gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
        gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
      }}
    >
      {files.slice(0, columns * rows).map((file) => (
        <div key={mediaSortId(file)} className="min-h-0 min-w-0">
          {renderCard(file, "caption")}
        </div>
      ))}
    </div>
  );
}

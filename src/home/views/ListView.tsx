// Rows with a small picture, as many as fit the box. A wide box has several
// columns of them, each read from top to bottom.
import { mediaSortId } from "@/lib/mediaSortId";
import type { CardVariant, HomeViewProps } from "./types";
import { listFit, type ListSize } from "./fit";

const ROWS: Record<ListSize, CardVariant> = {
  small: "row",
  medium: "row-medium",
  large: "row-large",
};

interface Props extends HomeViewProps {
  size: ListSize;
}

function ListView({ files, width, height, renderCard, size }: Props) {
  const { columns, rows } = listFit(width, height, size);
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
          {renderCard(file, ROWS[size])}
        </div>
      ))}
    </div>
  );
}

export const SmallListView = (props: HomeViewProps) => (
  <ListView {...props} size="small" />
);
export const MediumListView = (props: HomeViewProps) => (
  <ListView {...props} size="medium" />
);
export const LargeListView = (props: HomeViewProps) => (
  <ListView {...props} size="large" />
);

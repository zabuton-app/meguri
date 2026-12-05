import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/utils";
import { Panel } from "./Frame";
import {
  AUTO_GAP,
  AUTO_MIN_TILE,
  NAME_H,
  PHONE_COLS,
  PHONE_GAP,
} from "./ResultGrid";
import { LIST_ROW_H } from "./ResultList";
import {
  COLUMNS,
  DURATION_W,
  GUTTER,
  RATING_W,
  SIZE_W,
  TABLE_ROW_H,
  TableHeader,
} from "./ResultTable";
import { RESULTS_PANEL } from "./useResultsVirtualizer";

// Enough to fill a tall screen; the panel clips the rest.
const TILES = 48;
const ROWS = 16;

// The panel of the real views, clipped instead of scrolled.
const CLIPPED = cn(RESULTS_PANEL, "overflow-y-hidden");

/**
 * The results' shape while the first page loads, in place of a line of text,
 * so a workspace switch does not empty the panel and fill it again (#871).
 * The geometry is the real views': ResultGrid, ResultList and ResultTable.
 */
export function ResultsSkeleton({
  view,
  wide,
}: {
  view: "grid" | "list";
  /** The tablet layout, where the list is the table. */
  wide: boolean;
}) {
  const { t } = useI18n();
  // A live region reads its text, not a name, so the label is hidden text
  // and every placeholder (and the table's headings) is aria-hidden.
  const busy = { role: "status", "aria-busy": true } as const;
  const label = <span className="sr-only">{t("phone.loading")}</span>;

  if (view === "grid") {
    const grid = (
      <div
        data-skeleton-grid
        aria-hidden
        className="grid"
        // auto-fill's column count is ResultGrid's layoutFor():
        // floor((inner + gap) / (min + gap)), each column 1fr.
        style={
          wide
            ? {
                gridTemplateColumns: `repeat(auto-fill, minmax(${AUTO_MIN_TILE}px, 1fr))`,
                gap: `${AUTO_GAP}px`,
              }
            : {
                gridTemplateColumns: `repeat(${PHONE_COLS}, minmax(0, 1fr))`,
                gap: `${PHONE_GAP}px`,
              }
        }
      >
        {Array.from({ length: TILES }, (_, i) =>
          wide ? (
            <div key={i} className="flex flex-col">
              <Skeleton className="aspect-square w-full" />
              <div className="flex items-center" style={{ height: NAME_H }}>
                <Skeleton className="h-3 w-2/3" />
              </div>
            </div>
          ) : (
            <Skeleton key={i} className="aspect-square w-full" />
          ),
        )}
      </div>
    );
    return wide ? (
      // ResultGrid's own padding on the tablet (px-3 pt-3).
      <div {...busy} className={cn(CLIPPED, "px-3 pt-3")}>
        {label}
        {grid}
      </div>
    ) : (
      // ResultGrid's padding on the phone (p-2).
      <Panel as="main" className={cn(CLIPPED, "p-2")}>
        <div {...busy}>
          {label}
          {grid}
        </div>
      </Panel>
    );
  }

  if (wide)
    return (
      <div {...busy} className="flex min-h-0 flex-1 flex-col">
        {label}
        <div aria-hidden>
          <TableHeader />
        </div>
        <div aria-hidden className={cn(CLIPPED, GUTTER)}>
          {Array.from({ length: ROWS }, (_, i) => (
            <div
              key={i}
              data-skeleton-row
              className={COLUMNS}
              style={{ height: TABLE_ROW_H }}
            >
              <span className="flex min-w-0 items-center gap-3">
                <Skeleton className="h-11 w-[72px] shrink-0" />
                <Skeleton className="h-4 w-2/3" />
              </span>
              <Skeleton className="h-3 w-1/2" />
              <Skeleton className={cn("h-3", RATING_W)} />
              <Skeleton className={cn("h-3", DURATION_W)} />
              <Skeleton className={cn("h-3", SIZE_W)} />
            </div>
          ))}
        </div>
      </div>
    );

  return (
    // ResultList's padding (py-1).
    <Panel as="main" className={cn(CLIPPED, "py-1")}>
      <div {...busy}>
        {label}
        <div aria-hidden>
          {Array.from({ length: ROWS }, (_, i) => (
            <div
              key={i}
              data-skeleton-row
              className="flex items-center gap-3 px-3"
              style={{ height: LIST_ROW_H }}
            >
              <Skeleton className="h-[60px] w-24 shrink-0 rounded-lg" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-1/2" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </Panel>
  );
}

import { Clock, Heart, Star } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import type { FileRow } from "@/ipc/types";
import { formatDuration, formatSize } from "@/lib/format";
import { hasTimeline } from "@/lib/mediaKind";
import { dirOf, fileNameOf } from "@/lib/relPath";
import { cn } from "@/lib/utils";
import { THIN_SCROLL } from "./Frame";
import { NoResults, type OpenFile, type ResultsProps } from "./ResultList";
import { Thumb } from "./Thumb";
import { LONG_PRESS_CLASS, useLongPress } from "./useLongPress";
import { RESULTS_PANEL, useResultsVirtualizer } from "./useResultsVirtualizer";

export const TABLE_ROW_H = 56;
const rowHeight = () => TABLE_ROW_H;

// Each row is its own grid, so the auto columns get fixed widths to line up.
export const COLUMNS =
  "grid grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_auto_auto_auto] items-center gap-3 px-3";
export const RATING_W = "w-[84px]";
export const DURATION_W = "w-16 text-right";
export const SIZE_W = "w-20 text-right";
// The same gutter on the header and the rows keeps the columns aligned with
// or without a scrollbar.
export const GUTTER = "[scrollbar-gutter:stable]";

/** The column headings, shared with the loading skeleton. */
export function TableHeader() {
  const { t } = useI18n();
  return (
    <div
      role="row"
      className={cn(
        COLUMNS,
        GUTTER,
        THIN_SCROLL,
        "h-10 shrink-0 overflow-y-hidden border-b border-border text-xs text-muted",
      )}
    >
      <span role="columnheader">{t("phone.colName")}</span>
      <span role="columnheader">{t("phone.colFolder")}</span>
      <span role="columnheader" className={RATING_W}>
        {t("phone.colRating")}
      </span>
      <span role="columnheader" className={DURATION_W}>
        {t("phone.colDuration")}
      </span>
      <span role="columnheader" className={SIZE_W}>
        {t("phone.colSize")}
      </span>
    </div>
  );
}

// The tablet's list: the desktop's columns, without sorting.
export function ResultTable({
  files,
  onOpen,
  onMenu,
  watchLater,
  onEndReached,
  resetKey,
}: ResultsProps) {
  const { t } = useI18n();
  const { scrollRef, virtualizer, items } = useResultsVirtualizer({
    count: files.length,
    rowHeight,
    onEndReached,
    resetKey,
  });

  return (
    <div role="table" className="flex min-h-0 flex-1 flex-col">
      <TableHeader />
      <div
        role="rowgroup"
        ref={scrollRef}
        className={cn(RESULTS_PANEL, GUTTER)}
      >
        {files.length === 0 ? (
          <NoResults text={t("phone.noResults")} />
        ) : (
          <div
            className="relative w-full"
            style={{ height: virtualizer.getTotalSize() }}
          >
            {items.map((item) => {
              const f = files[item.index];
              return (
                <TableRow
                  key={`${f.workspaceId}:${f.id}`}
                  file={f}
                  onOpen={onOpen}
                  onMenu={onMenu}
                  queued={watchLater?.has(f.workspaceId, f.id)}
                  top={item.start}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function TableRow({
  file: f,
  onOpen,
  onMenu,
  queued,
  top,
}: {
  file: FileRow;
  onOpen: (file: OpenFile) => void;
  onMenu?: (file: FileRow) => void;
  /** In Watch Later. */
  queued?: boolean;
  top: number;
}) {
  const { t } = useI18n();
  const name = fileNameOf(f.relPath);
  const press = useLongPress(onMenu && (() => onMenu(f)));
  const duration = hasTimeline(f.kind) ? formatDuration(f.duration) : "";
  return (
    // The whole row opens the file; the name's button is how a keyboard does.
    <div
      role="row"
      data-slot="media-row"
      {...press}
      onClick={() => onOpen({ workspaceId: f.workspaceId, id: f.id })}
      className={cn(
        COLUMNS,
        LONG_PRESS_CLASS,
        "absolute left-0 w-full cursor-pointer text-sm text-fg hover:bg-surface",
      )}
      style={{ top, height: TABLE_ROW_H }}
    >
      <span role="cell" className="min-w-0">
        <button
          type="button"
          aria-label={[
            name,
            f.favorite ? t("phone.favorites") : "",
            queued ? t("watchLater.name") : "",
          ]
            .filter(Boolean)
            .join(", ")}
          className="flex min-h-11 w-full min-w-0 items-center gap-3 text-left"
        >
          <Thumb
            file={f}
            className="h-11 w-[72px] shrink-0 rounded-md"
            iconClassName="h-5 w-5"
          />
          <span className="truncate">{name}</span>
          {queued && (
            <Clock
              data-watch-later
              className="h-4 w-4 shrink-0 text-primary"
              aria-hidden
            />
          )}
          {f.favorite ? (
            <Heart
              className="h-4 w-4 shrink-0 text-error"
              fill="currentColor"
              aria-hidden
            />
          ) : null}
        </button>
      </span>
      <span role="cell" className="truncate text-muted">
        {dirOf(f.relPath)}
      </span>
      <span
        role="cell"
        aria-label={
          f.rating > 0 ? t("rating.value", { n: f.rating }) : undefined
        }
        className={cn("flex text-warn", RATING_W)}
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <Star
            key={n}
            className="h-3 w-3"
            fill={n <= f.rating ? "currentColor" : "none"}
            aria-hidden
          />
        ))}
      </span>
      <span role="cell" className={cn("text-muted tabular-nums", DURATION_W)}>
        {duration || "—"}
      </span>
      <span role="cell" className={cn("text-muted tabular-nums", SIZE_W)}>
        {formatSize(f.size)}
      </span>
    </div>
  );
}

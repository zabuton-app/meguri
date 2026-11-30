import { createElement } from "react";
import { Heart, Star } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import type { FileRow } from "@/ipc/types";
import { formatDuration, formatSize } from "@/lib/format";
import { hasTimeline, kindIcon } from "@/lib/mediaKind";
import { dirOf, fileNameOf } from "@/lib/relPath";
import { hasThumbFile, thumbUrl } from "@/lib/thumbUrl";
import { cn } from "@/lib/utils";
import { THIN_SCROLL } from "./Frame";
import { NoResults, type ResultsProps } from "./ResultList";
import { RESULTS_PANEL, useResultsVirtualizer } from "./useResultsVirtualizer";

const ROW_H = 56;
const rowHeight = () => ROW_H;

// Each row is its own grid, so the auto columns get fixed widths to line up.
const COLUMNS =
  "grid grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_auto_auto_auto] items-center gap-3 px-3";
const RATING_W = "w-[84px]";
const DURATION_W = "w-16 text-right";
const SIZE_W = "w-20 text-right";
// The same gutter on the header and the rows keeps the columns aligned with
// or without a scrollbar.
const GUTTER = "[scrollbar-gutter:stable]";

// The tablet's list: the desktop's columns, without sorting.
export function ResultTable({
  files,
  workspaceId,
  onOpen,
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
                  key={f.id}
                  file={f}
                  workspaceId={workspaceId}
                  onOpen={onOpen}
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
  workspaceId,
  onOpen,
  top,
}: {
  file: FileRow;
  workspaceId: string;
  onOpen: (id: number) => void;
  top: number;
}) {
  const src = hasThumbFile(f)
    ? thumbUrl(location.origin, workspaceId, f.id)
    : null;
  const name = fileNameOf(f.relPath);
  const duration = hasTimeline(f.kind) ? formatDuration(f.duration) : "";
  return (
    // The whole row opens the file; the name's button is how a keyboard does.
    <div
      role="row"
      onClick={() => onOpen(f.id)}
      className={cn(
        COLUMNS,
        "absolute left-0 w-full cursor-pointer text-sm hover:bg-surface",
      )}
      style={{ top, height: ROW_H }}
    >
      <span role="cell" className="min-w-0">
        <button
          type="button"
          aria-label={name}
          className="flex min-h-11 w-full min-w-0 items-center gap-3 text-left"
        >
          <span className="relative flex h-11 w-[72px] shrink-0 overflow-hidden rounded-md bg-overlay">
            {src ? (
              <img
                src={src}
                alt={name}
                loading="lazy"
                className="h-full w-full object-cover"
              />
            ) : (
              createElement(kindIcon(f.kind), {
                className: "m-auto h-5 w-5 text-muted",
                "aria-hidden": true,
              })
            )}
          </span>
          <span className="truncate">{name}</span>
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
      <span role="cell" className={cn("flex text-warn", RATING_W)}>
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

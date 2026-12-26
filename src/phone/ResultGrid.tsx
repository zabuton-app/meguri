import { useI18n } from "@/i18n/I18nProvider";
import type { FileRow } from "@/ipc/types";
import { formatDuration } from "@/lib/format";
import { hasTimeline } from "@/lib/mediaKind";
import { fileNameOf } from "@/lib/relPath";
import { cn } from "@/lib/utils";
import { FileBadges } from "./FileBadges";
import {
  fileLabel,
  NoResults,
  type OpenFile,
  type ResultsProps,
} from "./ResultList";
import { Thumb } from "./Thumb";
import { LONG_PRESS_CLASS, useLongPress } from "./useLongPress";
import { RESULTS_PANEL, useResultsVirtualizer } from "./useResultsVirtualizer";

export const PHONE_COLS = 3;
export const PHONE_GAP = 6;
/** Padding on each side of the phone's grid, inside its panel (p-2). */
export const PHONE_PAD = 8;
// The tablet's grid: as many tiles as fit, each named underneath.
export const AUTO_MIN_TILE = 160;
export const AUTO_GAP = 10;
const AUTO_PAD = 12;
export const NAME_H = 24;

interface Layout {
  cols: number;
  gap: number;
  /** Padding on each side of the scroll element. */
  pad: number;
  /** The name line under each tile, or 0. */
  nameH: number;
}

// width is the scroll element's client width.
function layoutFor(columns: number | "auto", width: number): Layout {
  if (columns !== "auto")
    return { cols: columns, gap: PHONE_GAP, pad: PHONE_PAD, nameH: 0 };
  const inner = width - 2 * AUTO_PAD;
  return {
    cols: Math.max(
      1,
      Math.floor((inner + AUTO_GAP) / (AUTO_MIN_TILE + AUTO_GAP)),
    ),
    gap: AUTO_GAP,
    pad: AUTO_PAD,
    nameH: NAME_H,
  };
}

// Square tiles: a row is one tile wide, plus the name and the gap below it.
function rowHeightFor(columns: number | "auto") {
  return (width: number) => {
    const { cols, gap, pad, nameH } = layoutFor(columns, width);
    const tile = Math.max(0, (width - 2 * pad - gap * (cols - 1)) / cols);
    return tile + nameH + gap;
  };
}

export function ResultGrid({
  files,
  onOpen,
  onMenu,
  watchLater,
  onEndReached,
  resetKey,
  columns = PHONE_COLS,
}: ResultsProps & { columns?: number | "auto" }) {
  const { t } = useI18n();
  const { scrollRef, virtualizer, items, width } = useResultsVirtualizer({
    count: (w) => Math.ceil(files.length / layoutFor(columns, w).cols),
    rowHeight: rowHeightFor(columns),
    onEndReached,
    resetKey,
  });
  const { cols, gap, nameH } = layoutFor(columns, width);

  const body =
    files.length === 0 ? (
      <NoResults text={t("phone.noResults")} />
    ) : (
      <div
        className="relative w-full"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {items.map((item) => (
          <div
            key={item.index}
            className="absolute left-0 grid w-full"
            style={{
              top: item.start,
              height: item.size - gap,
              columnGap: gap,
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              // Pinned to the row's height: an auto track grows to a portrait
              // thumbnail's own height and pushes the names out (#867).
              gridTemplateRows: "minmax(0, 1fr)",
            }}
          >
            {files
              .slice(item.index * cols, item.index * cols + cols)
              .map((f) => (
                <Tile
                  key={`${f.workspaceId}:${f.id}`}
                  file={f}
                  onOpen={onOpen}
                  onMenu={onMenu}
                  queued={watchLater?.has(f.workspaceId, f.id)}
                  named={nameH > 0}
                />
              ))}
          </div>
        ))}
      </div>
    );

  // On the tablet the grid sits in the library panel, under its header.
  return columns === "auto" ? (
    <div ref={scrollRef} className={cn(RESULTS_PANEL, "px-3 pt-3")}>
      {body}
    </div>
  ) : (
    // p-2 is PHONE_PAD. The last row's gap adds to the bottom's.
    <div ref={scrollRef} className={cn(RESULTS_PANEL, "p-2")}>
      {body}
    </div>
  );
}

function Tile({
  file: f,
  onOpen,
  onMenu,
  queued,
  named,
}: {
  file: FileRow;
  onOpen: (file: OpenFile) => void;
  onMenu?: (file: FileRow) => void;
  /** In Watch Later. */
  queued?: boolean;
  /** The file name under the tile. */
  named: boolean;
}) {
  const { t } = useI18n();
  const name = fileNameOf(f.relPath);
  const label = fileLabel(t, f, queued);
  const press = useLongPress(onMenu && (() => onMenu(f)));
  const thumb = (className: string) => (
    <Thumb
      file={f}
      // The card is the thumbnail alone, not the tile with the name: themes
      // take a card for a painted box, and a drop-shadow on an unpainted one
      // falls from the text too, which then shows twice.
      slot="media-card"
      className={cn("rounded-md", className)}
      iconClassName="h-8 w-8"
    >
      <FileBadges
        favorite={f.favorite === 1}
        watchLater={queued}
        rating={f.rating}
        duration={hasTimeline(f.kind) ? formatDuration(f.duration) : ""}
      />
    </Thumb>
  );
  return named ? (
    <button
      type="button"
      {...press}
      onClick={() => onOpen({ workspaceId: f.workspaceId, id: f.id })}
      aria-label={label}
      className={cn(
        LONG_PRESS_CLASS,
        "flex min-w-0 flex-col text-left text-fg",
      )}
    >
      {thumb("min-h-0 flex-1")}
      <span
        className="truncate text-[13px]"
        style={{ height: NAME_H, lineHeight: `${NAME_H}px` }}
      >
        {name}
      </span>
    </button>
  ) : (
    <button
      type="button"
      {...press}
      onClick={() => onOpen({ workspaceId: f.workspaceId, id: f.id })}
      aria-label={label}
      className={cn(LONG_PRESS_CLASS, "flex rounded-md")}
    >
      {thumb("min-w-0 flex-1")}
    </button>
  );
}

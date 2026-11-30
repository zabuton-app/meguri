import { createElement } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import type { FileRow } from "@/ipc/types";
import { formatDuration } from "@/lib/format";
import { hasTimeline, kindIcon } from "@/lib/mediaKind";
import { fileNameOf } from "@/lib/relPath";
import { hasThumbFile, thumbUrl } from "@/lib/thumbUrl";
import { FileBadges } from "./FileBadges";
import { Panel } from "./Frame";
import { NoResults, type ResultsProps } from "./ResultList";
import { RESULTS_PANEL, useResultsVirtualizer } from "./useResultsVirtualizer";

const COLS = 3;
const GAP = 3;

// Square tiles: a row is one tile wide plus the gap below it. The panel has
// no padding, so its client width is the grid's width.
const rowHeight = (width: number) =>
  Math.max(0, (width - GAP * (COLS - 1)) / COLS) + GAP;

export function ResultGrid({
  files,
  workspaceId,
  onOpen,
  onEndReached,
  resetKey,
}: ResultsProps) {
  const { t } = useI18n();
  const { scrollRef, virtualizer, items } = useResultsVirtualizer({
    count: Math.ceil(files.length / COLS),
    rowHeight,
    onEndReached,
    resetKey,
  });

  return (
    <Panel as="main" ref={scrollRef} className={RESULTS_PANEL}>
      {files.length === 0 ? (
        <NoResults text={t("phone.noResults")} />
      ) : (
        <div
          className="relative w-full"
          style={{ height: virtualizer.getTotalSize() }}
        >
          {items.map((item) => (
            <div
              key={item.index}
              className="absolute left-0 grid w-full grid-cols-3"
              style={{
                top: item.start,
                height: item.size - GAP,
                columnGap: GAP,
              }}
            >
              {files
                .slice(item.index * COLS, item.index * COLS + COLS)
                .map((f) => (
                  <Tile
                    key={f.id}
                    file={f}
                    workspaceId={workspaceId}
                    onOpen={onOpen}
                  />
                ))}
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

function Tile({
  file: f,
  workspaceId,
  onOpen,
}: {
  file: FileRow;
  workspaceId: string;
  onOpen: (id: number) => void;
}) {
  const src = hasThumbFile(f)
    ? thumbUrl(location.origin, workspaceId, f.id)
    : null;
  const name = fileNameOf(f.relPath);
  return (
    <button
      type="button"
      onClick={() => onOpen(f.id)}
      aria-label={name}
      className="relative flex overflow-hidden rounded-md bg-overlay"
    >
      {src ? (
        <img
          src={src}
          alt={name}
          loading="lazy"
          className="h-full w-full object-cover"
        />
      ) : (
        createElement(kindIcon(f.kind), {
          className: "m-auto h-8 w-8 text-muted",
          "aria-hidden": true,
        })
      )}
      <FileBadges
        favorite={f.favorite === 1}
        rating={f.rating}
        duration={hasTimeline(f.kind) ? formatDuration(f.duration) : ""}
      />
    </button>
  );
}

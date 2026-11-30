import { createElement } from "react";
import { Heart, Star } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import type { FileRow } from "@/ipc/types";
import { formatDuration, formatSize } from "@/lib/format";
import { hasTimeline, kindIcon } from "@/lib/mediaKind";
import { dirOf, fileNameOf } from "@/lib/relPath";
import { hasThumbFile, thumbUrl } from "@/lib/thumbUrl";
import { FileBadges } from "./FileBadges";
import { Panel } from "./Frame";
import { RESULTS_PANEL, useResultsVirtualizer } from "./useResultsVirtualizer";

export interface ResultsProps {
  files: FileRow[];
  workspaceId: string;
  onOpen: (id: number) => void;
  onEndReached: () => void;
  resetKey: string;
}

const ROW_H = 76;
const rowHeight = () => ROW_H;

export function ResultList({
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
    <Panel as="main" ref={scrollRef} className={RESULTS_PANEL}>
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
              <ListRow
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
    </Panel>
  );
}

export function NoResults({ text }: { text: string }) {
  return (
    <p className="absolute inset-0 flex items-center justify-center p-4 text-center text-muted">
      {text}
    </p>
  );
}

function ListRow({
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
  const facts = [
    formatSize(f.size),
    f.kind === "image" && f.width && f.height ? `${f.width}×${f.height}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <button
      type="button"
      onClick={() => onOpen(f.id)}
      aria-label={name}
      className="absolute left-0 flex w-full items-center gap-3 px-3 text-left"
      style={{ top, height: ROW_H }}
    >
      <span className="relative flex h-[60px] w-24 shrink-0 overflow-hidden rounded-lg bg-overlay">
        {src ? (
          <img
            src={src}
            alt={name}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          createElement(kindIcon(f.kind), {
            className: "m-auto h-6 w-6 text-muted",
            "aria-hidden": true,
          })
        )}
        <FileBadges
          duration={hasTimeline(f.kind) ? formatDuration(f.duration) : ""}
        />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[15px]">{name}</span>
        <span className="truncate text-xs text-muted">{dirOf(f.relPath)}</span>
        <span className="flex items-center gap-2 text-xs text-muted">
          <span className="flex shrink-0 text-warn">
            {[1, 2, 3, 4, 5].map((n) => (
              <Star
                key={n}
                className="h-3 w-3"
                fill={n <= f.rating ? "currentColor" : "none"}
                aria-hidden
              />
            ))}
          </span>
          <span className="truncate">{facts}</span>
        </span>
      </span>
      {f.favorite ? (
        <Heart
          className="h-5 w-5 shrink-0 text-error"
          fill="currentColor"
          aria-hidden
        />
      ) : null}
    </button>
  );
}

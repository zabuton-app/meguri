import { Clock, Heart, Star } from "lucide-react";
import { useI18n, type TFunc } from "@/i18n/I18nProvider";
import type { WatchLaterMembership } from "@/hooks/useWatchLater";
import type { FileRow } from "@/ipc/types";
import { formatDuration, formatSize } from "@/lib/format";
import { hasTimeline } from "@/lib/mediaKind";
import { dirOf, fileNameOf } from "@/lib/relPath";
import { cn } from "@/lib/utils";
import { FileBadges } from "./FileBadges";
import { Panel } from "./Frame";
import { Thumb } from "./Thumb";
import { LONG_PRESS_CLASS, useLongPress } from "./useLongPress";
import { RESULTS_PANEL, useResultsVirtualizer } from "./useResultsVirtualizer";

/** A file is identified by its workspace too: ids repeat across workspaces. */
export interface OpenFile {
  workspaceId: string;
  id: number;
}

export interface ResultsProps {
  files: FileRow[];
  onOpen: (file: OpenFile) => void;
  /** Asks for the file's menu; absent where nothing can be edited. */
  onMenu?: (file: FileRow) => void;
  watchLater?: WatchLaterMembership;
  onEndReached: () => void;
  resetKey: string;
}

export const LIST_ROW_H = 76;
const rowHeight = () => LIST_ROW_H;

export function ResultList({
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
    // The rows have their own sides (px-3); py-1 brings the top and bottom
    // to the same 12 px around the thumbnails.
    <Panel as="main" ref={scrollRef} className={cn(RESULTS_PANEL, "py-1")}>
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
    </Panel>
  );
}

/** A result's name for screen readers, with the favorite, rating and Watch
 *  Later its aria-hidden badges show. */
export function fileLabel(t: TFunc, f: FileRow, queued = false): string {
  return [
    fileNameOf(f.relPath),
    f.favorite ? t("phone.favorites") : "",
    f.rating > 0 ? t("rating.value", { n: f.rating }) : "",
    queued ? t("watchLater.name") : "",
  ]
    .filter(Boolean)
    .join(", ");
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
  const label = fileLabel(t, f, queued);
  const press = useLongPress(onMenu && (() => onMenu(f)));
  const facts = [
    formatSize(f.size),
    f.kind === "image" && f.width && f.height ? `${f.width}×${f.height}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <button
      type="button"
      {...press}
      onClick={() => onOpen({ workspaceId: f.workspaceId, id: f.id })}
      aria-label={label}
      className={cn(
        LONG_PRESS_CLASS,
        "absolute left-0 flex w-full items-center gap-3 px-3 text-left",
      )}
      style={{ top, height: LIST_ROW_H }}
    >
      <Thumb
        file={f}
        className="h-[60px] w-24 shrink-0 rounded-lg"
        iconClassName="h-6 w-6"
      >
        <FileBadges
          duration={hasTimeline(f.kind) ? formatDuration(f.duration) : ""}
        />
      </Thumb>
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
      {queued && (
        <Clock
          data-watch-later
          className="h-5 w-5 shrink-0 text-primary"
          aria-hidden
        />
      )}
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

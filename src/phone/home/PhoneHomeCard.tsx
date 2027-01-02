// A file on the phone's Home. Everything on it is always there: a finger does
// not hover.
import { Clock, Heart } from "lucide-react";
import type { CardVariant } from "@/home/views";
import { useI18n } from "@/i18n/I18nProvider";
import type { FileRow } from "@/ipc/types";
import { formatDuration } from "@/lib/format";
import { hasTimeline } from "@/lib/mediaKind";
import { fileNameOf } from "@/lib/relPath";
import { cn } from "@/lib/utils";
import { FileBadges } from "../FileBadges";
import { fileLabel } from "../ResultList";
import { Thumb } from "../Thumb";
import { LONG_PRESS_CLASS, useLongPress } from "../useLongPress";

type RowVariant = Extract<CardVariant, `row${string}`>;
/** The picture of a file in a list, by the size of its row. */
const PICTURES: Record<RowVariant, string> = {
  row: "w-14",
  "row-medium": "w-20",
  "row-large": "w-24",
};

export function PhoneHomeCard({
  file,
  detail,
  variant,
  queued,
  onOpen,
  onMenu,
}: {
  file: FileRow;
  /** The line under the name; "" for none. */
  detail: string;
  variant: CardVariant;
  /** In Watch Later. */
  queued: boolean;
  onOpen: () => void;
  onMenu: () => void;
}) {
  const { t } = useI18n();
  const press = useLongPress(onMenu);
  const name = fileNameOf(file.relPath);
  const label = fileLabel(t, file, queued);
  const duration = hasTimeline(file.kind) ? formatDuration(file.duration) : "";

  if (variant in PICTURES)
    return (
      <button
        type="button"
        data-slot="media-row"
        {...press}
        onClick={onOpen}
        aria-label={label}
        className={cn(
          LONG_PRESS_CLASS,
          "flex h-full w-full items-center gap-2 overflow-hidden rounded-card pr-2 pl-1 text-left text-fg",
        )}
      >
        <Thumb
          file={file}
          className={cn(
            "my-1 shrink-0 self-stretch rounded-item",
            PICTURES[variant as RowVariant],
          )}
          iconClassName="h-5 w-5"
        >
          <FileBadges duration={variant === "row" ? "" : duration} />
        </Thumb>
        <span className="flex min-w-0 flex-1 flex-col">
          <span
            className={
              variant === "row-large"
                ? "line-clamp-2 text-sm break-words"
                : "truncate text-sm leading-5"
            }
          >
            {name}
          </span>
          {detail && (
            <span className="truncate text-2xs leading-4 text-muted">
              {detail}
            </span>
          )}
        </span>
        {file.rating > 0 && (
          <span className="shrink-0 text-xs text-warn">★{file.rating}</span>
        )}
        {queued && (
          <Clock
            data-watch-later
            className="h-4 w-4 shrink-0 text-primary"
            aria-hidden
          />
        )}
        {file.favorite === 1 && (
          <Heart
            className="h-4 w-4 shrink-0 text-error"
            fill="currentColor"
            aria-hidden
          />
        )}
      </button>
    );

  return (
    <button
      type="button"
      data-slot="media-card"
      {...press}
      onClick={onOpen}
      aria-label={label}
      className={cn(
        LONG_PRESS_CLASS,
        "flex h-full w-full flex-col overflow-hidden rounded-card border border-border bg-surface text-left text-fg",
      )}
    >
      <Thumb
        file={file}
        className="min-h-0 w-full flex-1"
        iconClassName="h-8 w-8"
      >
        <FileBadges
          favorite={file.favorite === 1}
          watchLater={queued}
          rating={file.rating}
          duration={duration}
        />
      </Thumb>
      {/* None on the wall, as in the phone's grid of large tiles. */}
      {variant !== "overlay" && (
        <span
          data-slot="home-card-caption"
          className="flex w-full shrink-0 flex-col border-t border-border px-2 py-1.5"
        >
          <span className="truncate text-xs">{name}</span>
          {/* Keeps its line without a detail, so that the pictures of a row are
              of one height. */}
          <span className="min-h-4 truncate text-2xs leading-4 text-muted">
            {detail}
          </span>
        </span>
      )}
    </button>
  );
}

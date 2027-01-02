// A file on the phone's Home. Everything on it is always there: a finger does
// not hover.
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
  return (
    <button
      type="button"
      data-slot="media-card"
      {...press}
      onClick={onOpen}
      aria-label={fileLabel(t, file, queued)}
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
          duration={hasTimeline(file.kind) ? formatDuration(file.duration) : ""}
        />
      </Thumb>
      {/* None on the wall, as in the phone's grid of large tiles. */}
      {variant !== "overlay" && (
        <span
          data-slot="home-card-caption"
          className="flex w-full shrink-0 flex-col border-t border-border px-2 py-1.5"
        >
          <span className="truncate text-xs">{fileNameOf(file.relPath)}</span>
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

// A file on Home. Lighter than the list's MediaCard, which belongs to a list:
// its selection, its drags and its tags.
import { memo, useEffect, useEffectEvent, useRef, useState } from "react";
import { HashLink } from "@/components/HashLink";
import { FavoriteButton } from "@/components/FavoriteButton";
import { MediaThumbnail } from "@/components/MediaThumbnail";
import { RatingButton } from "@/components/RatingButton";
import { RatingStarsView } from "@/components/RatingStars";
import { WatchLaterButton } from "@/components/WatchLaterButton";
import { useActivateFile } from "@/audio/useActivateFile";
import { getFocusedFile, setFocusedFile } from "@/hooks/useFocusedFile";
import { useHoverActivation } from "@/hooks/useHoverActivation";
import { useWatchLaterHotkey } from "@/hooks/useWatchLaterHotkey";
import type { WatchLaterMembership } from "@/hooks/useWatchLater";
import type { FileRow } from "@/ipc/types";
import { useFavoriteFxLive } from "@/lib/fileFxStore";
import { fileHref } from "@/lib/fileHref";
import { formatDuration } from "@/lib/format";
import { hasTimeline } from "@/lib/mediaKind";
import { mediaSortId } from "@/lib/mediaSortId";
import { fileNameOf } from "@/lib/relPath";
import { cn } from "@/lib/utils";
import type { CardVariant } from "./views";

interface Props {
  file: FileRow;
  mediaBase: string;
  /** The line under the name; "" for none. */
  detail: string;
  variant: CardVariant;
  tabIndex: 0 | -1;
  /** Home is in front: the "W" key works on the focused card. */
  active: boolean;
  watchLater: WatchLaterMembership;
  /** Called once, as the card appears. */
  onShown?: (file: FileRow) => void;
}

// The heart and the clock: one above the other on a picture, and side by side at
// the end of a row, which keeps the room for them.
const BUTTONS = {
  card: {
    favorite: "absolute right-1 top-1 z-10 rounded-item bg-bg/70 p-1",
    watchLater: "absolute right-1 top-9 z-10 rounded-item bg-bg/70 p-1",
  },
  row: {
    favorite: "absolute inset-y-0 right-2 z-10 my-auto size-6",
    watchLater: "absolute inset-y-0 right-8 z-10 my-auto size-6",
  },
};
/** Under the name; the line of detail leaves the room for them. */
const STARS: Record<CardVariant, string> = {
  caption: "bottom-1.5 left-2",
  overlay: "bottom-1.5 left-1 rounded-item bg-bg/70 px-1",
  // The second of two centered lines, past the picture.
  row: "left-17 top-1/2",
};
const CAPTION: Record<CardVariant, string> = {
  caption: "border-t border-border px-2 py-1.5",
  // Dark in every theme, as it lies on a picture.
  overlay:
    "pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-black/40 px-2 py-1.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100",
  row: "min-w-0 flex-1 justify-center pl-2 pr-16",
};

export const HomeCard = memo(function HomeCard({
  file,
  mediaBase,
  detail,
  variant,
  tabIndex,
  active,
  watchLater,
  onShown,
}: Props) {
  const { onThumbnailClick } = useActivateFile();
  const { active: hot, handlers } = useHoverActivation();
  const [focused, setFocused] = useState(false);
  const watchLaterRef = useRef<HTMLButtonElement>(null);
  useWatchLaterHotkey({ active: active && focused, buttonRef: watchLaterRef });
  // A heart a menu just took off stays for its settle (see lib/fileFxStore).
  const favoriteFxLive = useFavoriteFxLive(file);
  const pinnedFavorite = !!file.favorite || favoriteFxLive;
  const row = variant === "row";
  const buttons = BUTTONS[row ? "row" : "card"];
  const queued = watchLater.has(file.workspaceId, file.id);
  const name = fileNameOf(file.relPath);

  const shown = useEffectEvent(() => onShown?.(file));
  useEffect(() => shown(), []);

  // For the command menu, which acts on the focused file.
  useEffect(() => {
    if (!focused) return;
    setFocusedFile(file);
    return () => {
      if (getFocusedFile() === file) setFocusedFile(null);
    };
  }, [focused, file]);

  return (
    <div
      // The name of a file in the list, so that a theme for those fits here.
      data-slot={row ? "media-row" : "media-card"}
      data-file-key={mediaSortId(file)}
      onMouseEnter={handlers.onMouseEnter}
      onMouseLeave={handlers.onMouseLeave}
      onFocus={() => {
        handlers.onFocus();
        setFocused(true);
      }}
      onBlur={(e) => {
        handlers.onBlur(e);
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
      }}
      className={cn(
        "group relative flex h-full flex-col overflow-hidden rounded-card transition-colors",
        row
          ? "@container hover:bg-fg/10"
          : "border border-border bg-surface hover:border-border-strong",
      )}
    >
      <HashLink
        to={fileHref(file.id, file.workspaceId)}
        onClick={onThumbnailClick(file)}
        tabIndex={tabIndex}
        draggable={false}
        aria-label={name}
        // The ring is drawn over the picture (see MediaCard).
        className={cn(
          "flex min-h-0 flex-1 rounded-[inherit] outline-none after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary",
          !row && "flex-col",
        )}
      >
        <span
          data-slot="home-card-picture"
          className={cn(
            "group/thumb relative block overflow-hidden bg-overlay text-muted",
            row ? "my-1 ml-1 w-14 shrink-0 rounded-item" : "min-h-0 flex-1",
          )}
        >
          <MediaThumbnail
            file={file}
            mediaBase={mediaBase}
            fallbackIconSize={row ? "size-4" : undefined}
            showPlayOverlay={!row}
          />
          {!row && hasTimeline(file.kind) && !!file.duration && (
            <span
              className={cn(
                "absolute rounded-item bg-bg/70 px-1 text-2xs text-fg",
                variant === "overlay" ? "left-1 top-1" : "bottom-1 right-1",
              )}
            >
              {formatDuration(file.duration)}
            </span>
          )}
        </span>
        <span
          data-slot="home-card-caption"
          className={cn("flex flex-col", CAPTION[variant])}
        >
          <span
            title={file.relPath}
            className={cn(
              "truncate text-xs",
              variant === "overlay" ? "text-white" : "text-fg",
            )}
          >
            {name}
          </span>
          <span
            className={cn(
              // Beside the stars, which are outside the link. Keeps its line
              // without a detail, for them.
              "min-h-4 truncate text-2xs leading-4",
              row ? "@xs:pl-20" : "pl-20 text-right",
              variant === "overlay" ? "text-white/80" : "text-muted",
            )}
          >
            {detail}
          </span>
        </span>
      </HashLink>
      {/* A module is one tab stop, so a favorite's heart and the clock of a
          queued file, which are always there, are out of the tab order until
          the card is in use. */}
      {(hot || pinnedFavorite) && (
        <FavoriteButton
          fileId={file.id}
          workspaceId={file.workspaceId}
          favorite={file.favorite}
          tabIndex={hot ? undefined : -1}
          className={cn(buttons.favorite, !pinnedFavorite && "card-control-in")}
        />
      )}
      {(hot || queued) && (
        <WatchLaterButton
          ref={watchLaterRef}
          fileId={file.id}
          workspaceId={file.workspaceId}
          watchLater={watchLater}
          tabIndex={hot ? undefined : -1}
          className={cn(buttons.watchLater, !queued && "card-control-in")}
        />
      )}
      {/* A picture of the wall is left clear until it is rated or in use. */}
      {(variant !== "overlay" || file.rating > 0 || hot) && (
        <div
          className={cn(
            "absolute z-10 flex h-4 items-center",
            STARS[variant],
            // A narrow row has no room for both (the list drops its stars too).
            row && detail && "hidden @xs:flex",
          )}
        >
          {hot ? (
            <RatingButton
              fileId={file.id}
              workspaceId={file.workspaceId}
              rating={file.rating}
              size={12}
            />
          ) : (
            <RatingStarsView value={file.rating} size={12} file={file} />
          )}
        </div>
      )}
    </div>
  );
});

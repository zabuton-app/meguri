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

// The heart and the clock: one above the other, or side by side in a small row,
// which has no height for two. A row keeps the room for them at its end.
const ON_PICTURE = {
  favorite: "right-1 top-1 rounded-item bg-bg/70 p-1",
  watchLater: "right-1 top-9 rounded-item bg-bg/70 p-1",
};
const AT_END = {
  favorite: "bottom-1/2 right-2 size-6",
  watchLater: "right-2 top-1/2 size-6",
};

interface Look {
  picture: string;
  caption: string;
  name: string;
  detail: string;
  /** Outside the link, so placed over the room the caption leaves for them. */
  stars: string;
  favorite: string;
  watchLater: string;
}

const LOOKS: Record<CardVariant, Look> = {
  caption: {
    picture: "min-h-0 flex-1",
    caption: "border-t border-border px-2 py-1.5",
    name: "truncate text-xs text-fg",
    detail: "pl-20 text-right text-2xs text-muted",
    stars: "bottom-1.5 left-2",
    ...ON_PICTURE,
  },
  overlay: {
    picture: "min-h-0 flex-1",
    // Dark in every theme, as it lies on a picture.
    caption:
      "pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-black/40 px-2 py-1.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100",
    name: "truncate text-xs text-white",
    detail: "pl-20 text-right text-2xs text-white/80",
    stars: "bottom-1.5 left-1 rounded-item bg-bg/70 px-1",
    ...ON_PICTURE,
  },
  row: {
    picture: "my-1 ml-1 w-14 shrink-0 rounded-item",
    caption: "min-w-0 flex-1 justify-center pl-2 pr-16",
    name: "truncate text-xs text-fg",
    detail: "text-2xs text-muted @xs:pl-20",
    stars: "left-17 top-1/2",
    favorite: "inset-y-0 right-2 my-auto size-6",
    watchLater: "inset-y-0 right-8 my-auto size-6",
  },
  "row-medium": {
    picture: "my-1 ml-1 w-20 shrink-0 rounded-item",
    caption: "min-w-0 flex-1 justify-center pl-2 pr-10",
    name: "truncate text-sm leading-5 text-fg",
    detail: "text-xs text-muted @xs:pl-20",
    stars: "left-23 top-1/2 mt-0.5",
    ...AT_END,
  },
  // Tall enough for a line of its own for the stars, under the detail.
  "row-large": {
    picture: "my-1 ml-1 w-20 shrink-0 rounded-item @3xs:w-24 @xs:w-34",
    caption: "min-w-0 flex-1 pb-6 pl-2 pr-10 pt-1",
    name: "line-clamp-2 break-words text-sm leading-5 text-fg",
    detail: "text-xs text-muted",
    stars: "bottom-1.5 left-23 @3xs:left-27 @xs:left-37",
    ...AT_END,
  },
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
  const row = variant.startsWith("row");
  const look = LOOKS[variant];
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
            look.picture,
          )}
        >
          <MediaThumbnail
            file={file}
            mediaBase={mediaBase}
            fallbackIconSize={variant === "row" ? "size-4" : undefined}
            showPlayOverlay={!row}
          />
          {variant !== "row" && hasTimeline(file.kind) && !!file.duration && (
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
          className={cn("flex flex-col", look.caption)}
        >
          <span title={file.relPath} className={look.name}>
            {name}
          </span>
          <span
            className={cn(
              // Beside the stars, which are outside the link. Keeps its line
              // without a detail, for them.
              "min-h-4 truncate leading-4",
              look.detail,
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
          className={cn(
            "absolute z-10",
            look.favorite,
            !pinnedFavorite && "card-control-in",
          )}
        />
      )}
      {(hot || queued) && (
        <WatchLaterButton
          ref={watchLaterRef}
          fileId={file.id}
          workspaceId={file.workspaceId}
          watchLater={watchLater}
          tabIndex={hot ? undefined : -1}
          className={cn(
            "absolute z-10",
            look.watchLater,
            !queued && "card-control-in",
          )}
        />
      )}
      {/* A picture of the wall is left clear until it is rated or in use. */}
      {(variant !== "overlay" || file.rating > 0 || hot) && (
        <div
          className={cn(
            "absolute z-10 flex h-4 items-center",
            look.stars,
            // A narrow row has no room for both (the list drops its stars too).
            (variant === "row" || variant === "row-medium") &&
              detail &&
              "hidden @xs:flex",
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

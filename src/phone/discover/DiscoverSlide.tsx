import { useRef, useState, type CSSProperties } from "react";
import { Sparkles } from "lucide-react";
import { FavoriteButton } from "@/components/FavoriteButton";
import { RatingButton } from "@/components/RatingButton";
import { WatchLaterButton } from "@/components/WatchLaterButton";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import type { WatchLaterMembership } from "@/hooks/useWatchLater";
import { useI18n } from "@/i18n/I18nProvider";
import type { FileRow } from "@/ipc/types";
import { discoverReasonLabel } from "@/lib/discoverReason";
import { mediaSrcOf } from "@/lib/mediaSrc";
import { isRemoteId } from "@/lib/remote";
import { fileNameOf } from "@/lib/relPath";
import { hasThumbFile, thumbUrl } from "@/lib/thumbUrl";
import { Marks } from "../FileInfo";
import { fileLabel } from "../ResultList";
import { Thumb } from "../Thumb";
import { FeedVideo } from "./FeedVideo";

// A light theme's colors are too dark on a picture, so the marks have their own
// here (as in VideoPlayer).
const ON_PICTURE = {
  "--c-muted": "#e5e5e5",
  "--c-error": "#ff6b6b",
  "--c-accent2": "#fbbf24",
  "--c-primary": "#7dd3fc",
} as CSSProperties;
const ROUND = "size-12 rounded-full bg-black/40 backdrop-blur-md";

export function DiscoverSlide({
  file,
  active,
  near,
  muted,
  onSoundRefused,
  watchLater,
  onOpen,
}: {
  file: FileRow;
  /** The one on screen, with no file open over the feed. */
  active: boolean;
  /** The feed rests on it or beside it: the picture itself may load. */
  near: boolean;
  muted: boolean;
  onSoundRefused: () => void;
  watchLater: WatchLaterMembership;
  /** `at` is where its video is, in seconds; absent when it has not played. */
  onOpen: (at?: number) => void;
}) {
  const { t } = useI18n();
  const reducedMotion = usePrefersReducedMotion();
  const position = useRef<number>(undefined);
  const { id, workspaceId } = file;
  const cover = hasThumbFile(file)
    ? thumbUrl(location.origin, workspaceId, id)
    : null;
  const plays = file.kind === "video" && active && !reducedMotion;

  return (
    <div className="relative h-full w-full overflow-hidden bg-black text-white">
      <button
        type="button"
        data-slot="discover-media"
        aria-label={fileLabel(t, file, watchLater.has(workspaceId, id))}
        onClick={() => onOpen(plays ? position.current : undefined)}
        className="absolute inset-0 block h-full w-full"
      >
        {cover && (
          <img
            src={cover}
            alt=""
            aria-hidden
            draggable={false}
            className="absolute inset-0 h-full w-full scale-110 object-cover opacity-50 blur-2xl"
          />
        )}
        <Thumb
          file={file}
          contain
          loading="eager"
          className="absolute inset-0 h-full w-full bg-transparent"
          iconClassName="h-24 w-24 text-white/60"
        />
        {file.kind === "image" && near && <FullImage file={file} />}
        {plays && (
          <FeedVideo
            file={file}
            muted={muted}
            onSoundRefused={onSoundRefused}
            positionRef={position}
          />
        )}
      </button>
      {/* Lets taps through to the picture, except on its own buttons. */}
      <div
        style={ON_PICTURE}
        className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black/80 to-transparent px-4 pt-20 pb-[max(--spacing(4),calc(env(safe-area-inset-bottom)/var(--phone-scale,1)))]"
      >
        <div className="flex items-end gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h2 className="line-clamp-2 text-[17px] font-semibold break-all">
              {fileNameOf(file.relPath)}
            </h2>
            {file.discoverReason && (
              <p className="flex items-center gap-1.5 text-[13px] text-white/80">
                <Sparkles className="h-4 w-4 shrink-0" aria-hidden />
                {discoverReasonLabel(t, file.discoverReason)}
              </p>
            )}
          </div>
          <div className="pointer-events-auto flex shrink-0 flex-col gap-3">
            <FavoriteButton
              fileId={id}
              workspaceId={workspaceId}
              favorite={file.favorite}
              size={24}
              className={ROUND}
            />
            <WatchLaterButton
              fileId={id}
              workspaceId={workspaceId}
              watchLater={watchLater}
              size={24}
              className={ROUND}
            />
          </div>
        </div>
        {/* A line of its own, which large text does not push under the buttons. */}
        <div className="pointer-events-auto flex min-h-11 w-fit items-center">
          {isRemoteId(workspaceId) ? (
            <Marks file={file} />
          ) : (
            <RatingButton
              fileId={id}
              workspaceId={workspaceId}
              rating={file.rating}
              size={24}
              starClassName="flex h-11 w-10 items-center justify-center"
            />
          )}
        </div>
      </div>
    </div>
  );
}

/** The picture itself over its thumbnail, once it is here. */
function FullImage({ file }: { file: FileRow }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <img
      src={mediaSrcOf(location.origin, file.workspaceId, file.id)}
      alt=""
      draggable={false}
      onLoad={() => setLoaded(true)}
      className={`absolute inset-0 h-full w-full object-contain ${loaded ? "" : "invisible"}`}
    />
  );
}

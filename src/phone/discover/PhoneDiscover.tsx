// Discovery on a phone or a tablet (#1158): one file fills the screen, and a
// swipe to the left brings the next. The browser does the swiping (scroll snap); this
// only follows which file it came to rest on.
import { useCallback, useEffect, useRef, useState } from "react";
import { Volume2, VolumeX, X } from "lucide-react";
import { DISCOVER_ORDERS, type DiscoverOrder } from "@shared/discover";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { useWatchLater } from "@/hooks/useWatchLater";
import { useI18n } from "@/i18n/I18nProvider";
import type { TranslationKey } from "@/i18n/locales/ja";
import type { FileRow, SearchQuery } from "@/ipc/types";
import { cn } from "@/lib/utils";
import {
  DISCOVER_ORDER_KEY,
  markShown,
  parseDiscoverOrder,
} from "@/routes/Discover/utils";
import { useWide } from "../useWide";
import { Loading, LoadFailed } from "../WorkspacePicker";
import { DiscoverSlide } from "./DiscoverSlide";
import { useFeed } from "./useFeed";

// The phone page is a browser tab with no title bar to leave room for.
// eslint-disable-next-line no-restricted-syntax -- see above
const SCREEN = "fixed inset-0 z-10 bg-bg text-fg";
const ON_PICTURE =
  "pointer-events-auto h-11 rounded-full bg-black/40 text-white backdrop-blur-md";

/** The feed has come to rest once it has not moved for this long. Until then
 *  only thumbnails load, so that flicking past videos does not start each. */
export const SETTLE_MS = 150;
/** Draw more with this many files left after it. */
const DRAW_AHEAD = 5;
/** Files drawn on either side of the one on screen. */
const NEAR = 1;

const ORDER_LABEL: Record<DiscoverOrder, TranslationKey> = {
  forgotten: "discover.order.forgotten",
  random: "discover.order.random",
  recent: "discover.order.recent",
};

export function PhoneDiscover({
  workspaceId,
  filter,
  covered,
  onOpen,
  onClose,
}: {
  workspaceId: string;
  filter: SearchQuery;
  /** A file is open over it. */
  covered: boolean;
  /** `at` is where the file's video is, in seconds. */
  onOpen: (file: FileRow, at?: number) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const wide = useWide();
  const [order, setOrder] = useLocalStorage<DiscoverOrder>(
    DISCOVER_ORDER_KEY,
    "forgotten",
    parseDiscoverOrder,
  );
  const [muted, setMuted] = useState(true);
  const mute = useCallback(() => setMuted(true), []);

  useEffect(() => {
    if (covered) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.repeat && !e.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [covered, onClose]);

  return (
    <div
      role="dialog"
      aria-label={t("discover.title")}
      data-slot="discover-feed"
      inert={covered}
      aria-hidden={covered || undefined}
      // Hidden under the phone's file screen, whose background a theme may
      // clear; a tablet's is a dialog over it. visibility keeps the scroll
      // position.
      className={cn(SCREEN, covered && !wide && "invisible")}
    >
      <Feed
        // Another order is another feed, from its start. So is what Home stands
        // for, when what is shared changes.
        key={`${workspaceId}:${order}`}
        workspaceId={workspaceId}
        filter={filter}
        order={order}
        covered={covered}
        muted={muted}
        onSoundRefused={mute}
        onOpen={onOpen}
      />
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-2 px-3 pt-[max(--spacing(3),calc(env(safe-area-inset-top)/var(--phone-scale,1)))]">
        <button
          type="button"
          onClick={onClose}
          aria-label={t("common.close")}
          className={cn(
            ON_PICTURE,
            "flex w-11 shrink-0 items-center justify-center",
          )}
        >
          <X className="h-5 w-5" aria-hidden />
        </button>
        {/* The system's own picker, which opens within the thumb's reach. */}
        <select
          value={order}
          onChange={(e) => setOrder(parseDiscoverOrder(e.target.value))}
          aria-label={t("discover.order.label")}
          className={cn(ON_PICTURE, "ml-auto min-w-0 pr-2 pl-4 text-[15px]")}
        >
          {DISCOVER_ORDERS.map((o) => (
            <option key={o} value={o} className="bg-bg text-fg">
              {t(ORDER_LABEL[o])}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setMuted(!muted)}
          aria-label={t(muted ? "phone.remote.unmute" : "phone.remote.mute")}
          className={cn(
            ON_PICTURE,
            "flex w-11 shrink-0 items-center justify-center",
          )}
        >
          {muted ? (
            <VolumeX className="h-5 w-5" aria-hidden />
          ) : (
            <Volume2 className="h-5 w-5" aria-hidden />
          )}
        </button>
      </div>
    </div>
  );
}

function Feed({
  workspaceId,
  filter,
  order,
  covered,
  muted,
  onSoundRefused,
  onOpen,
}: {
  workspaceId: string;
  filter: SearchQuery;
  order: DiscoverOrder;
  covered: boolean;
  muted: boolean;
  onSoundRefused: () => void;
  onOpen: (file: FileRow, at?: number) => void;
}) {
  const { t } = useI18n();
  const watchLater = useWatchLater();
  const { files, first, more, ended } = useFeed(workspaceId, filter, order);
  // The file on screen, and the one the feed last came to rest on.
  const [current, setCurrent] = useState(0);
  const [rested, setRested] = useState(0);

  const shown = files[current] as FileRow | undefined;
  // Before the draw below, which tells the host about it.
  useEffect(() => {
    if (shown) markShown(shown);
  }, [shown]);

  const { mutate: drawMore, isPending, isError } = more;
  // A failed draw waits for its retry button.
  const wanted =
    files.length > 0 &&
    files.length - current <= DRAW_AHEAD &&
    !ended &&
    !isPending &&
    !isError;
  useEffect(() => {
    if (wanted) drawMore();
  }, [wanted, drawMore]);

  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const onScroll = (el: HTMLElement) => {
    clearTimeout(timer.current);
    if (el.clientWidth === 0) return;
    const at = Math.round(el.scrollLeft / el.clientWidth);
    setCurrent(at);
    timer.current = setTimeout(() => setRested(at), SETTLE_MS);
  };

  // For the arrow keys, on a tablet with a keyboard.
  const focus = useCallback((el: HTMLDivElement | null) => {
    el?.focus({ preventScroll: true });
  }, []);

  if (files.length === 0)
    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center">
        {first.isError ? (
          <LoadFailed
            onRetry={() => void first.refetch()}
            message={t("discover.loadFailed")}
          />
        ) : first.isPending ? (
          <Loading />
        ) : (
          <p className="text-muted">{t("discover.empty")}</p>
        )}
      </div>
    );

  return (
    <div
      ref={focus}
      tabIndex={-1}
      onScroll={(e) => onScroll(e.currentTarget)}
      className="flex h-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-contain bg-black outline-none [scrollbar-width:none]"
    >
      {files.map((file, i) => (
        // Every file keeps its place, and may have more than one; only those
        // near are drawn.
        <div key={i} className="h-full w-full shrink-0 snap-start snap-always">
          {Math.abs(i - current) <= NEAR && (
            <DiscoverSlide
              file={file}
              active={i === rested && !covered}
              near={Math.abs(i - rested) <= NEAR}
              muted={muted}
              onSoundRefused={onSoundRefused}
              watchLater={watchLater}
              onOpen={(at) => onOpen(file, at)}
            />
          )}
        </div>
      ))}
      {isError && (
        <div className="flex h-full w-full shrink-0 snap-start flex-col items-center justify-center bg-bg p-6 text-fg">
          <LoadFailed
            onRetry={() => drawMore()}
            message={t("discover.loadFailed")}
          />
        </div>
      )}
    </div>
  );
}

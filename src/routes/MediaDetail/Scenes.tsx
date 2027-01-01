import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { frameTimes } from "@/filmstrip/frames";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { usePreferences } from "@/settings/PreferencesProvider";
import type { TFunc } from "@/i18n/I18nProvider";
import { MainThumbStar } from "./MainThumbStar";
import { fmtTime, isSameThumbSource, isThumbPendingFor } from "./utils";

/** How long a file must stay on screen before its scene frames are requested. */
const SCENE_FRAME_DELAY_MS = 400;
/** How long playback leaves the row alone after the user browses it. */
const USER_SCROLL_HOLD_MS = 2000;
/** The boxes' height (h-24), in rem. */
const BOX_HEIGHT_REM = 6;
/** The boxes' shape while the video's is unknown. */
const DEFAULT_RATIO = 5 / 3;
/** Shapes closer than this are the same: a frame's height is rounded. */
const RATIO_TOLERANCE = 0.02;

export function Scenes({
  id,
  total,
  width,
  height,
  currentSceneIndex = null,
  mediaBase,
  wsId,
  thumbOffsetSec,
  pendingThumbSec,
  mainThumbUrl,
  mainThumbPending,
  onSeek,
  onSetMainThumb,
  t,
}: {
  id: number;
  total: number;
  /** The video's size as stored, null when unknown. */
  width: number | null;
  height: number | null;
  currentSceneIndex?: number | null;
  mediaBase: string;
  wsId: string;
  thumbOffsetSec: number | null;
  /** sec being applied (or null if a revert-to-auto is in flight); undefined when idle. */
  pendingThumbSec: number | null | undefined;
  /** Cache-busted URL of the file's current main thumbnail (null until generated). */
  mainThumbUrl: string | null;
  /** True while a regeneration is in flight; overlays a spinner on the preview. */
  mainThumbPending: boolean;
  onSeek: (t: number) => void;
  /** Omitted for a file that cannot be changed: no star on the scenes. */
  onSetMainThumb?: (sec: number | null) => void;
  t: TFunc;
}) {
  // Representative scene times at even intervals (the center of each segment).
  // The count is user-configurable in settings (default 12).
  const { sceneCount } = usePreferences();
  const reducedMotion = usePrefersReducedMotion();
  const scenes = frameTimes(total, sceneCount);
  // Frames are extracted by ffmpeg on the media server and an unmounted <img> does not
  // cancel its request, so skimming past a file would queue frames for every file passed.
  // Only request them once the user has stayed on the file for a moment.
  const [framesDueId, setFramesDueId] = useState<number | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setFramesDueId(id), SCENE_FRAME_DELAY_MS);
    // Drop the grant when the file changes, so returning to an earlier file waits again.
    return () => {
      clearTimeout(timer);
      setFramesDueId(null);
    };
  }, [id]);
  const framesDue = framesDueId === id;
  // Every box is as wide as its frame will be, so the row does not shift while
  // the frames load. The stored size can be wrong: a video rotated by its
  // metadata is stored unrotated, and then the first frame corrects the boxes.
  const [frameRatio, setFrameRatio] = useState<{
    id: number;
    ratio: number;
  } | null>(null);
  const ratio =
    frameRatio?.id === id
      ? frameRatio.ratio
      : width && height
        ? width / height
        : DEFAULT_RATIO;
  const boxWidth = `${BOX_HEIGHT_REM * ratio}rem`;
  const onFrameSize = (frameWidth: number, frameHeight: number) => {
    if (!frameWidth || !frameHeight) return;
    const measured = frameWidth / frameHeight;
    if (Math.abs(measured / ratio - 1) > RATIO_TOLERANCE)
      setFrameRatio({ id, ratio: measured });
  };
  const viewportRef = useRef<HTMLDivElement>(null);
  const sceneButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const heldUntil = useRef(0);
  // The row starts at the first scene.
  const scrolledFor = useRef({ index: 0, ratio });

  useEffect(() => {
    if (currentSceneIndex == null) return;
    const last = scrolledFor.current;
    if (last.index === currentSceneIndex && last.ratio === ratio) return;
    const viewport = viewportRef.current;
    const button = sceneButtons.current[currentSceneIndex];
    if (!viewport || !button) return;
    scrolledFor.current = { index: currentSceneIndex, ratio };
    if (Date.now() < heldUntil.current) return;

    const viewportRect = viewport.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    viewport.scrollTo({
      left:
        viewport.scrollLeft +
        buttonRect.left -
        viewportRect.left +
        buttonRect.width / 2 -
        viewport.clientWidth / 2,
      behavior: reducedMotion ? "auto" : "smooth",
    });
  }, [currentSceneIndex, framesDue, ratio, reducedMotion]);

  const holdAutoScroll = () => {
    heldUntil.current = Date.now() + USER_SCROLL_HOLD_MS;
  };

  return (
    <section className="border-t border-border py-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase text-muted">
          {t("media.scenes")}
        </h3>
        {/* Live preview of the file's main thumbnail so the user sees the change land,
            instead of having to navigate back to the list to confirm. */}
        {mainThumbUrl && (
          <div className="flex items-center gap-2 text-2xs text-muted">
            <span>{t("media.currentMainThumb")}</span>
            <div
              className="relative h-10 overflow-hidden rounded-item border border-border bg-black"
              aria-busy={mainThumbPending}
            >
              <img src={mainThumbUrl} alt="" className="h-full w-auto" />
              {mainThumbPending && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/55">
                  <Loader2 size={14} className="animate-spin text-white" />
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      <ScrollArea
        className="w-full"
        // Room for the current scene's outline, which the viewport clips.
        viewportClassName="px-1 pt-1 pb-3"
        viewportRef={viewportRef}
        onPointerDown={holdAutoScroll}
        onTouchStart={holdAutoScroll}
        onWheel={holdAutoScroll}
      >
        <div className="flex gap-2">
          {!framesDue &&
            // Hold each thumb's box while waiting, so the rail and the sections
            // below it do not jump on every prev/next.
            scenes.map((_, i) => (
              <div
                key={i}
                data-testid="scene-placeholder"
                className={`shrink-0 overflow-hidden rounded-item border border-border ${
                  i === currentSceneIndex
                    ? "outline-2 outline-offset-2 outline-[var(--c-fg)]"
                    : ""
                }`}
              >
                <Skeleton
                  className="h-24 rounded-none"
                  style={{ width: boxWidth }}
                />
              </div>
            ))}
          {framesDue &&
            scenes.map((sec, i) => {
              const isMain = isSameThumbSource(thumbOffsetSec, sec);
              const pending = isThumbPendingFor(pendingThumbSec, sec, isMain);
              return (
                <SceneThumb
                  key={i}
                  id={id}
                  sec={sec}
                  boxWidth={boxWidth}
                  onFrameSize={onFrameSize}
                  isCurrent={i === currentSceneIndex}
                  buttonRef={(el) => {
                    sceneButtons.current[i] = el;
                  }}
                  mediaBase={mediaBase}
                  wsId={wsId}
                  isMainThumb={isMain}
                  thumbPending={pending}
                  onSeek={onSeek}
                  onSetMainThumb={onSetMainThumb}
                  t={t}
                />
              );
            })}
        </div>
      </ScrollArea>
    </section>
  );
}

// A single scene thumbnail. Shows a skeleton until the frame image loads,
// since frames are fetched lazily (ffmpeg renders them on demand).
function SceneThumb({
  id,
  sec,
  boxWidth,
  onFrameSize,
  isCurrent,
  buttonRef,
  mediaBase,
  wsId,
  isMainThumb,
  thumbPending,
  onSeek,
  onSetMainThumb,
  t,
}: {
  id: number;
  sec: number;
  boxWidth: string;
  onFrameSize: (width: number, height: number) => void;
  isCurrent: boolean;
  buttonRef: (el: HTMLButtonElement | null) => void;
  mediaBase: string;
  wsId: string;
  isMainThumb: boolean;
  thumbPending: boolean;
  onSeek: (t: number) => void;
  onSetMainThumb?: (sec: number | null) => void;
  t: TFunc;
}) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="group/scene relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => onSeek(sec)}
        aria-current={isCurrent ? "true" : undefined}
        className={`relative block overflow-hidden rounded-item border transition hover:border-[var(--c-primary)] ${
          isMainThumb ? "border-[var(--c-primary)]" : "border-border"
        } ${isCurrent ? "outline-2 outline-offset-2 outline-[var(--c-fg)]" : ""}`}
        title={t("scene.seekTo", { time: fmtTime(sec) })}
      >
        {!loaded && <Skeleton className="absolute inset-0 rounded-none" />}
        <img
          src={`${mediaBase}/ws/${wsId}/frame/${id}?t=${sec}`}
          alt={t("scene.alt", { time: fmtTime(sec) })}
          loading="lazy"
          onLoad={(e) => {
            setLoaded(true);
            onFrameSize(
              e.currentTarget.naturalWidth,
              e.currentTarget.naturalHeight,
            );
          }}
          style={{ width: boxWidth }}
          className={`h-24 max-w-none bg-black object-contain transition group-hover/scene:opacity-85 ${
            loaded ? "opacity-100" : "opacity-0"
          }`}
        />
        <span className="absolute bottom-1 right-1 rounded-item bg-black/75 px-1 text-2xs tabular-nums text-white">
          {fmtTime(sec)}
        </span>
      </button>
      {onSetMainThumb && (
        <MainThumbStar
          isMainThumb={isMainThumb}
          pending={thumbPending}
          onClick={() => onSetMainThumb(isMainThumb ? null : sec)}
          t={t}
          // Stay visible while it's the active main thumb; otherwise fade in on hover/focus.
          alwaysVisible={isMainThumb}
        />
      )}
    </div>
  );
}

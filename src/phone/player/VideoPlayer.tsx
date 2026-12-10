import { useRef, useState } from "react";
import type { CSSProperties, PointerEvent } from "react";
import { Controls } from "./Controls";
import { SLIDE_MS } from "../useSwipe";
import { SceneStrip, sceneTimes } from "./SceneStrip";
import { SeekBar } from "./SeekBar";
import { useFullscreen } from "./useFullscreen";
import { SIDE_STEP, useSideTaps } from "./useSideTaps";
import type { Player } from "./usePlayer";

// The utilities read these variables directly (`@theme inline`), so they are
// the ones to override: the theme's muted text and track can be too dark on black.
const ON_BLACK = {
  "--c-muted": "#d4d4d4",
  "--c-border": "#6b7280",
} as CSSProperties;

// phone.html uses viewport-fit=cover, so the layer keeps clear of the notch
// and the home indicator itself.
const SAFE_AREA: CSSProperties = {
  paddingTop: "env(safe-area-inset-top)",
  paddingRight: "env(safe-area-inset-right)",
  paddingBottom: "env(safe-area-inset-bottom)",
  paddingLeft: "env(safe-area-inset-left)",
};

// The phone page is a browser tab with no title bar to leave room for.
// eslint-disable-next-line no-restricted-syntax -- see above
const LAYER = "fixed inset-0 z-50";

/** Vertical travel a swipe needs to open or close the scenes in fullscreen. */
const SWIPE_PX = 40;
/** How much more vertical than horizontal that swipe must be. */
const VERTICAL_RATIO = 1.5;

export function VideoPlayer({
  player,
  poster,
  bookmarks,
  frameAt,
}: {
  player: Player;
  poster?: string;
  bookmarks: number[];
  frameAt: (sec: number) => string;
}) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const fs = useFullscreen(el);
  const { ref, src } = player;
  // In fullscreen the scenes below the player are out of view; a swipe up
  // brings them over the video, as video apps do with their lists.
  const [scenesOpen, setScenesOpen] = useState(false);
  const start = useRef<{ id: number; x: number; y: number } | null>(null);
  // The video toggles play on click; a swipe is not a tap (as in useSwipe).
  const swallowClick = useRef(false);
  // Leaving fullscreen, by the button or by the system, closes them.
  const [wasFullscreen, setWasFullscreen] = useState(fs.active);
  if (wasFullscreen !== fs.active) {
    setWasFullscreen(fs.active);
    if (!fs.active) setScenesOpen(false);
  }
  const onPointerDown = (e: PointerEvent) => {
    swallowClick.current = false;
    start.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: PointerEvent) => {
    const s = start.current;
    start.current = null;
    if (!fs.active || !s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (
      Math.abs(dy) < SWIPE_PX ||
      Math.abs(dy) <= Math.abs(dx) * VERTICAL_RATIO
    )
      return;
    swallowClick.current = true;
    setScenesOpen(dy < 0);
  };
  const taps = useSideTaps({
    toggle: () => player.toggle(),
    seekBy: (d) => player.seekBy(d),
    canSeek: player.canSeek,
  });
  return (
    <div
      ref={setEl}
      // Fullscreen is for watching; a stray swipe must not change the file.
      data-no-swipe={fs.active || undefined}
      style={
        fs.active ? { ...ON_BLACK, ...(fs.fallback && SAFE_AREA) } : undefined
      }
      className={
        fs.active
          ? `flex flex-col bg-black text-white ${fs.fallback ? LAYER : "h-full w-full"}`
          : ""
      }
    >
      <div
        className={
          // overflow-hidden: the scenes wait below the video's box.
          fs.active
            ? "relative flex min-h-0 flex-1 flex-col overflow-hidden"
            : "relative"
        }
      >
        <video
          ref={ref}
          src={src}
          poster={poster}
          playsInline
          preload="metadata"
          onClickCapture={(e) => {
            if (!swallowClick.current) return;
            swallowClick.current = false;
            // From a key (no pointer), so not the end of a swipe.
            if (e.detail === 0) return;
            e.stopPropagation();
          }}
          onClick={taps.onClick}
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => {
            start.current = null;
          }}
          // No double-tap zoom on iOS, which would swallow the second tap.
          className={
            fs.active
              ? // touch-none: the browser would otherwise take the vertical
                // drag and cancel the pointer before the swipe ends.
                "min-h-0 w-full flex-1 touch-none bg-black object-contain"
              : "block max-h-[calc(60svh/var(--phone-scale,1))] w-full touch-manipulation bg-black object-contain"
          }
        />
        {taps.hint && (
          // Over the video, so fixed colors; a hint, not a control.
          <span
            key={taps.hint.key}
            aria-hidden
            className={`pointer-events-none absolute top-1/2 -translate-y-1/2 rounded-full bg-black/60 px-3 py-1.5 text-sm font-semibold text-white tabular-nums ${
              taps.hint.side === "back" ? "left-4" : "right-4"
            }`}
          >
            {taps.hint.side === "back" ? `-${SIDE_STEP}` : `+${SIDE_STEP}`}
          </span>
        )}
        {fs.active && player.duration !== null && (
          // Mounted for the whole of fullscreen, so it can slide up from
          // below; hidden from focus and screen readers while it waits.
          <div
            data-scenes-band
            aria-hidden={!scenesOpen || undefined}
            inert={!scenesOpen}
            className={`absolute inset-x-0 bottom-0 bg-black/60 px-2 transition-transform motion-reduce:transition-none ${
              scenesOpen ? "translate-y-0" : "translate-y-full"
            }`}
            style={{ transitionDuration: `${SLIDE_MS}ms` }}
          >
            <SceneStrip
              scenes={sceneTimes(player.duration, bookmarks)}
              position={player.position}
              onSeek={(sec) => player.seek(sec)}
              frameAt={frameAt}
            />
          </div>
        )}
      </div>
      <div className="px-2 pt-1">
        <Controls
          player={player}
          onFullscreen={() => fs.toggle()}
          fullscreen={fs.active}
        >
          <SeekBar
            position={player.position}
            duration={player.duration}
            disabled={!player.canSeek}
            bookmarks={bookmarks}
            onSeek={(sec) => player.seek(sec)}
            frameAt={frameAt}
          />
        </Controls>
      </div>
    </div>
  );
}

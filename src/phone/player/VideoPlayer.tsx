import { useState } from "react";
import type { CSSProperties } from "react";
import { Controls } from "./Controls";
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
          fs.active ? "relative flex min-h-0 flex-1 flex-col" : "relative"
        }
      >
        <video
          ref={ref}
          src={src}
          poster={poster}
          playsInline
          preload="metadata"
          onClick={taps.onClick}
          // No double-tap zoom on iOS, which would swallow the second tap.
          className={
            fs.active
              ? "min-h-0 w-full flex-1 touch-manipulation bg-black object-contain"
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

import { useState } from "react";
import type { CSSProperties } from "react";
import { Controls } from "./Controls";
import { SeekBar } from "./SeekBar";
import { useFullscreen } from "./useFullscreen";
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
  return (
    <div
      ref={setEl}
      style={
        fs.active ? { ...ON_BLACK, ...(fs.fallback && SAFE_AREA) } : undefined
      }
      className={
        fs.active
          ? `flex flex-col bg-black text-white ${fs.fallback ? LAYER : "h-full w-full"}`
          : ""
      }
    >
      <video
        ref={ref}
        src={src}
        poster={poster}
        playsInline
        preload="metadata"
        onClick={() => player.toggle()}
        className={
          fs.active
            ? "min-h-0 w-full flex-1 bg-black object-contain"
            : "max-h-[60svh] w-full bg-black object-contain"
        }
      />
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

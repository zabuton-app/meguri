import { useState } from "react";
import type { CSSProperties } from "react";
import { Controls } from "./Controls";
import { SeekBar } from "./SeekBar";
import { useFullscreen } from "./useFullscreen";
import type { Player } from "./usePlayer";

// Over black the theme's muted and border colors can be too dark to read.
const ON_BLACK = {
  "--color-muted": "#d4d4d4",
  "--color-border": "#6b7280",
} as CSSProperties;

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
      style={fs.active ? ON_BLACK : undefined}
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
            : "w-full bg-black"
        }
      />
      <div className="px-3">
        <SeekBar
          position={player.position}
          duration={player.duration}
          disabled={!player.canSeek}
          bookmarks={bookmarks}
          onSeek={(sec) => player.seek(sec)}
          frameAt={frameAt}
        />
        <Controls
          player={player}
          onFullscreen={() => fs.toggle()}
          fullscreen={fs.active}
        />
      </div>
    </div>
  );
}

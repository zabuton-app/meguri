import { Music } from "lucide-react";
import { SpectrumCanvas } from "@/audio/SpectrumCanvas";
import { PATTERN_LAYOUT } from "@/audio/spectrumPatterns";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { cn } from "@/lib/utils";
import { hasWebAudio } from "./analyser";
import { useAudioActions, useLoadedAudio } from "./audioContext";
import { Controls } from "./Controls";
import { SeekBar } from "./SeekBar";
import { SpectrumMenu } from "./SpectrumMenu";
import type { Player } from "./usePlayer";

/**
 * The file view's audio stage and controls; the element itself is the
 * AudioProvider's. The stage is laid out as the desktop's (AudioStage), but
 * the controls stay below it: a phone has no hover to bring them back with.
 */
export function AudioPlayer({
  player,
  cover,
  bookmarks,
}: {
  player: Player;
  cover?: string;
  bookmarks: number[];
}) {
  const { ensureAnalyser, setSpectrum } = useAudioActions();
  const { file, spectrum } = useLoadedAudio();
  const reducedMotion = usePrefersReducedMotion();
  const webAudio = hasWebAudio();
  const pattern = webAudio && !reducedMotion ? spectrum : null;
  const layout = pattern && PATTERN_LAYOUT[pattern];
  return (
    <div>
      <div
        className={cn(
          "relative flex aspect-video max-h-[calc(60svh/var(--phone-scale,1))] w-full items-center justify-center overflow-hidden",
          cover ? "bg-black" : "bg-overlay text-muted",
        )}
      >
        {cover ? (
          <img
            src={cover}
            alt=""
            // A mouse drag on it is a swipe, not the browser's image drag.
            draggable={false}
            className="h-full w-full object-contain"
          />
        ) : (
          <Music
            className={cn(
              !layout && "size-1/3",
              layout?.glyph === "center" && "size-11",
              layout?.glyph === "corner" && "absolute top-3.5 left-4 size-5",
            )}
            strokeWidth={1.5}
            aria-hidden
          />
        )}
        {/* Once a file is loaded: until then there is no element to tap. */}
        {pattern && layout && file && (
          <SpectrumCanvas
            pattern={pattern}
            getAnalyser={ensureAnalyser}
            active={player.playing}
            mode={cover ? "overlay" : "full"}
            className={cover ? layout.overlayBox : "absolute inset-0"}
          />
        )}
        {webAudio && (
          <SpectrumMenu
            value={spectrum}
            onChange={setSpectrum}
            disabled={reducedMotion}
            className="absolute right-1 bottom-1"
          />
        )}
      </div>
      <div className="px-2 pt-1">
        <Controls player={player}>
          <SeekBar
            position={player.position}
            duration={player.duration}
            disabled={!player.canSeek}
            bookmarks={bookmarks}
            onSeek={(sec) => player.seek(sec)}
          />
        </Controls>
      </div>
    </div>
  );
}

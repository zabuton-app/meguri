import { useCallback, useEffect, useRef, useState } from "react";
import { BarChart3, Image, Music } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import { Controls } from "./Controls";
import { SeekBar } from "./SeekBar";
import { Visualizer, connectAnalyser, hasWebAudio } from "./Visualizer";
import type { Player } from "./usePlayer";

export function AudioPlayer({
  player,
  cover,
  bookmarks,
}: {
  player: Player;
  cover?: string;
  bookmarks: number[];
}) {
  const { t } = useI18n();
  const [media, setMedia] = useState<HTMLMediaElement | null>(null);
  const [visualizer, setVisualizer] = useState(false);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const webAudio = hasWebAudio();
  const { ref: playerRef, src } = player;
  const ref = useCallback(
    (el: HTMLAudioElement | null) => {
      setMedia(el);
      playerRef(el);
    },
    [playerRef],
  );
  useEffect(
    () => () => {
      void ctxRef.current?.close().catch(() => {});
      ctxRef.current = null;
    },
    [],
  );
  // Plain playback stays native: the element is routed through Web Audio only
  // once the visualizer is first asked for, inside this tap.
  const toggle = () => {
    if (!visualizer && media && !ctxRef.current) {
      const graph = connectAnalyser(media);
      if (graph) {
        ctxRef.current = graph.ctx;
        setAnalyser(graph.analyser);
      }
    }
    setVisualizer((v) => !v);
  };
  return (
    <div>
      <div className="flex justify-center p-3">
        <div className="relative h-60 w-60">
          {!visualizer &&
            (cover ? (
              <img
                src={cover}
                alt=""
                className="h-full w-full rounded-panel object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center rounded-panel bg-surface text-muted">
                <Music className="h-16 w-16" aria-hidden />
              </div>
            ))}
          {webAudio && (
            <div
              className={
                visualizer
                  ? "h-full w-full overflow-hidden rounded-panel bg-surface"
                  : undefined
              }
            >
              <Visualizer
                analyser={analyser}
                active={visualizer}
                playing={player.playing}
              />
            </div>
          )}
          {webAudio && (
            <button
              type="button"
              aria-label={t(
                visualizer ? "phone.showCover" : "phone.showVisualizer",
              )}
              onClick={toggle}
              className="absolute right-1 bottom-1 flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white"
            >
              {visualizer ? (
                <Image className="h-5 w-5" aria-hidden />
              ) : (
                <BarChart3 className="h-5 w-5" aria-hidden />
              )}
            </button>
          )}
        </div>
      </div>
      <audio ref={ref} src={src} preload="metadata" />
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

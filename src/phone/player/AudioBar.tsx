import { Pause, Play, X } from "lucide-react";
import { NowPlayingBars } from "@/audio/NowPlayingBars";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import type { FileRow } from "@/ipc/types";
import { useI18n } from "@/i18n/I18nProvider";
import { fileNameOf } from "@/lib/relPath";
import { Thumb } from "../Thumb";
import { useAudioActions, useLoadedAudio } from "./audioContext";
import { SeekBar } from "./SeekBar";

const BUTTON =
  "flex h-11 w-11 shrink-0 items-center justify-center rounded-full";

/** The loaded audio over the library, as the desktop's player bar: one row on
 *  the tablet, the seek bar on a row of its own on the phone. */
export function AudioBar({
  wide,
  onOpen,
}: {
  wide: boolean;
  /** Opens the loaded file, which carries on as it is. */
  onOpen: (file: FileRow) => void;
}) {
  const { t } = useI18n();
  const { file, player } = useLoadedAudio();
  const { close } = useAudioActions();
  const reducedMotion = usePrefersReducedMotion();
  if (!file) return null;
  const name = fileNameOf(file.relPath);
  return (
    <div
      data-slot="audio-player-bar"
      role="region"
      aria-label={t("player.audio.region")}
      className={`flex shrink-0 items-center gap-x-2 text-sm text-fg ${
        wide
          ? "border-t border-border px-3 py-1"
          : "flex-wrap rounded-panel border border-border bg-bg px-2 pt-1"
      }`}
    >
      <button
        type="button"
        onClick={() => onOpen(file)}
        aria-label={`${t("player.audio.openDetail")}: ${name}`}
        className={`flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left ${wide ? "max-w-64" : ""}`}
      >
        <Thumb
          file={file}
          className="h-9 w-9 shrink-0 rounded-item"
          iconClassName="h-4 w-4"
        >
          {player.playing && !reducedMotion && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-white">
              <NowPlayingBars playing />
            </span>
          )}
        </Thumb>
        <span className="min-w-0 truncate">{name}</span>
      </button>
      <button
        type="button"
        aria-label={player.playing ? t("phone.pause") : t("phone.play")}
        onClick={() => player.toggle()}
        className={BUTTON}
      >
        {player.playing ? (
          <Pause className="h-5 w-5" fill="currentColor" aria-hidden />
        ) : (
          <Play className="h-5 w-5" fill="currentColor" aria-hidden />
        )}
      </button>
      <div className={wide ? "min-w-0 flex-1" : "order-last w-full px-1"}>
        <SeekBar
          inline
          position={player.position}
          duration={player.duration}
          disabled={!player.canSeek}
          bookmarks={[]}
          onSeek={(sec) => player.seek(sec)}
        />
      </div>
      <button
        type="button"
        aria-label={t("player.audio.close")}
        onClick={close}
        className={`${BUTTON} text-muted`}
      >
        <X className="h-5 w-5" aria-hidden />
      </button>
    </div>
  );
}

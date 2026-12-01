import {
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
} from "lucide-react";
import type { ReactNode } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import type { Player } from "./usePlayer";

const STEP = 10;
const BUTTON =
  "flex h-11 w-11 items-center justify-center rounded-full disabled:opacity-40";

export function Controls({
  player,
  onFullscreen,
  fullscreen = false,
}: {
  player: Player;
  onFullscreen?: () => void;
  fullscreen?: boolean;
}) {
  const { t } = useI18n();
  const side = (label: string, icon: ReactNode, delta: number) => (
    <button
      type="button"
      aria-label={label}
      disabled={!player.canSeek}
      onClick={() => player.seekBy(delta)}
      className={BUTTON}
    >
      {icon}
    </button>
  );
  return (
    <div className="flex items-center justify-center gap-4 py-1">
      {side(
        t("phone.back10"),
        <RotateCcw className="h-6 w-6" aria-hidden />,
        -STEP,
      )}
      <button
        type="button"
        aria-label={player.playing ? t("phone.pause") : t("phone.play")}
        onClick={() => player.toggle()}
        className="flex h-14 w-14 items-center justify-center rounded-full bg-primary text-bg"
      >
        {player.playing ? (
          <Pause className="h-7 w-7" fill="currentColor" aria-hidden />
        ) : (
          <Play className="h-7 w-7" fill="currentColor" aria-hidden />
        )}
      </button>
      {side(
        t("phone.forward10"),
        <RotateCw className="h-6 w-6" aria-hidden />,
        STEP,
      )}
      {onFullscreen && (
        <button
          type="button"
          aria-label={
            fullscreen ? t("phone.exitFullscreen") : t("phone.fullscreen")
          }
          onClick={onFullscreen}
          className={BUTTON}
        >
          {fullscreen ? (
            <Minimize className="h-6 w-6" aria-hidden />
          ) : (
            <Maximize className="h-6 w-6" aria-hidden />
          )}
        </button>
      )}
    </div>
  );
}

import { Maximize, Minimize, Pause, Play } from "lucide-react";
import type { ReactNode } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { SpeedSheet } from "./SpeedSheet";
import type { Player } from "./usePlayer";

const BUTTON =
  "flex h-11 w-11 shrink-0 items-center justify-center rounded-full";

/** Play/pause on the left, the seek bar (`children`) in the middle,
 *  fullscreen on the right when `onFullscreen` is given. */
export function Controls({
  player,
  onFullscreen,
  fullscreen = false,
  sheetContainer,
  children,
}: {
  player: Player;
  onFullscreen?: () => void;
  fullscreen?: boolean;
  /** Where the speeds open: the fullscreen element, while there is one. */
  sheetContainer?: HTMLElement | null;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    // The buttons line up with the bar's 44 px touch area, above its times.
    <div data-no-swipe className="flex flex-wrap items-start gap-x-2">
      <button
        type="button"
        aria-label={player.playing ? t("phone.pause") : t("phone.play")}
        onClick={() => player.toggle()}
        className={`${BUTTON} bg-primary text-bg`}
      >
        {player.playing ? (
          <Pause className="h-5 w-5" fill="currentColor" aria-hidden />
        ) : (
          <Play className="h-5 w-5" fill="currentColor" aria-hidden />
        )}
      </button>
      <div className="ml-3 min-w-32 flex-1">{children}</div>
      <SpeedSheet
        speed={player.speed}
        onChange={(speed) => player.setSpeed(speed)}
        container={sheetContainer}
        className={BUTTON}
      />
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
      {player.playFailed && (
        <p role="alert" className="w-full pb-2 text-center text-sm">
          {t("phone.playFailed")}
        </p>
      )}
    </div>
  );
}

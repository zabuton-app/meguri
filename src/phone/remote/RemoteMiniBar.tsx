import { MonitorPlay, Pause, Play } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import { useRemote } from "./remoteContext";
import { usePlaybackView } from "./usePlaybackView";

const POLL_MS = 5000;

/** Over the library once a file was played on the host from this page, as
 *  the audio bar: what the host plays, and the way back to the remote. */
export function RemoteMiniBar() {
  const { active } = useRemote();
  return active ? <MiniBar /> : null;
}

function MiniBar() {
  const { t } = useI18n();
  const { hostName, openRemote } = useRemote();
  const { state, problem, send } = usePlaybackView(POLL_MS);
  // Gone while nothing plays there; the remote is still a tap away in a file.
  if (!state || (!state.file && !state.hidden)) return null;
  const title = state.hidden ? t("phone.remote.hidden") : state.title;
  return (
    <div
      role="region"
      aria-label={t("phone.remote.playingOn", { name: hostName })}
      className="flex shrink-0 items-center gap-2 rounded-panel border border-border bg-bg px-2 text-sm text-fg"
    >
      <button
        type="button"
        onClick={openRemote}
        className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left"
      >
        <MonitorPlay className="h-5 w-5 shrink-0 text-primary" aria-hidden />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-xs text-muted">
            {t("phone.remote.playingOn", { name: hostName })}
          </span>
          <span className="truncate">{title}</span>
        </span>
      </button>
      <button
        type="button"
        disabled={!!problem}
        aria-label={state.playing ? t("phone.pause") : t("phone.play")}
        onClick={() => send({ type: state.playing ? "pause" : "play" })}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full disabled:opacity-40"
      >
        {state.playing ? (
          <Pause className="h-5 w-5" fill="currentColor" aria-hidden />
        ) : (
          <Play className="h-5 w-5" fill="currentColor" aria-hidden />
        )}
      </button>
    </div>
  );
}

// Where a paired phone's control of this PC's playback lands (#851): reports
// what plays to main, and runs the commands main hands over, each with a
// toast naming the phone. Renders nothing;
// it sits inside the audio provider, whose bar plays the audio a phone sends.
import { useEffect } from "react";
import { toast } from "sonner";
import { useAudioActions } from "@/audio/useAudioPlayer";
import { useI18n } from "@/i18n/I18nProvider";
import { api, events } from "@/ipc/client";
import { commandToastText } from "./commandToast";
import {
  runPlaybackCommand,
  type PlaybackCommandTargets,
} from "./playbackCommand";
import { startPlaybackReport } from "./playbackReport";

const TOAST_ID = "remote-playback";

export function RemotePlayback({
  navigate,
}: {
  /** Stable; a new one subscribes again. */
  navigate: PlaybackCommandTargets["navigate"];
}) {
  const { t } = useI18n();
  const audio = useAudioActions();
  useEffect(() => startPlaybackReport(api.remotePlaybackReport), []);
  useEffect(
    () =>
      events.onRemotePlaybackCommand((e) => {
        // Whoever is at the PC sees who did what. One toast, updated, so a
        // dragged volume slider does not stack them.
        const { title, description } = commandToastText(e, t);
        toast(title, { id: TOAST_ID, description });
        void runPlaybackCommand(e, {
          navigate,
          audio,
          fileGet: api.fileGet,
        }).catch(() => {});
      }),
    [navigate, audio, t],
  );
  return null;
}

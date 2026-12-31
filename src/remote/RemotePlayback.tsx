// Where a paired phone's control of this PC's playback lands (#851): reports
// what plays to main, and runs the commands main hands over. Renders nothing;
// it sits inside the audio provider, whose bar plays the audio a phone sends.
import { useEffect } from "react";
import { useAudioActions } from "@/audio/useAudioPlayer";
import { api, events } from "@/ipc/client";
import { runPlaybackCommand } from "./playbackCommand";
import { startPlaybackReport } from "./playbackReport";

export function RemotePlayback({
  navigate,
}: {
  /** Stable; a new one subscribes again. */
  navigate: (to: string) => void;
}) {
  const audio = useAudioActions();
  useEffect(() => startPlaybackReport(api.remotePlaybackReport), []);
  useEffect(
    () =>
      events.onRemotePlaybackCommand(
        (e) =>
          void runPlaybackCommand(e, {
            navigate,
            audio,
            fileGet: api.fileGet,
          }).catch(() => {}),
      ),
    [navigate, audio],
  );
  return null;
}

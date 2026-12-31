// Runs a paired phone's command on this window's playback (#851).
import type { RemotePlaybackCommandEvent } from "@shared/ipc/schema";
import type { AudioActions } from "@/audio/context";
import { controlMediaSession } from "@/hooks/useMediaSession";
import { setMuted, setVolume } from "@/hooks/useVolume";
import type { api } from "@/ipc/client";
import { fileHref } from "@/lib/fileHref";

export interface PlaybackCommandTargets {
  /** Opens a route; a video plays in the file's detail view. */
  navigate: (to: string) => void;
  audio: Pick<AudioActions, "play">;
  fileGet: typeof api.fileGet;
}

export async function runPlaybackCommand(
  { command }: RemotePlaybackCommandEvent,
  { navigate, audio, fileGet }: PlaybackCommandTargets,
): Promise<void> {
  switch (command.type) {
    case "play_file": {
      const { workspaceId, fileId } = command.file;
      if (command.kind === "video") {
        // The detail view starts a video it opens, from `t` when given.
        navigate(fileHref(fileId, workspaceId, { t: command.position }));
        return;
      }
      // Audio plays in the bar, over whatever is on screen.
      const file = await fileGet(fileId, workspaceId);
      if (file)
        audio.play({ ...file, workspaceId }, workspaceId, {
          startAt: command.position,
        });
      return;
    }
    case "volume":
      return setVolume(command.volume);
    case "muted":
      return setMuted(command.muted);
    default:
      return controlMediaSession(command);
  }
}

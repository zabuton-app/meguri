// Runs a paired phone's command on this window's playback (#851).
import type { RemotePlaybackCommandEvent } from "@shared/ipc/schema";
import type { AudioActions } from "@/audio/context";
import { controlMediaSession } from "@/hooks/useMediaSession";
import { setMuted, setVolume } from "@/hooks/useVolume";
import type { api } from "@/ipc/client";
import { barSessionHeld } from "@/audio/barSession";
import { fileHref, PLAY_NOW } from "@/lib/fileHref";

export interface PlaybackCommandTargets {
  /** Opens a route; a video plays in the file's detail view. */
  navigate: (to: string, opts: { state: unknown }) => void;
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
      // The detail view starts what it opens, from `t` when given. Audio goes
      // there too while the playlist player is open: that covers the bar and
      // keeps the media session, so nothing could pause the audio.
      if (command.kind === "video" || barSessionHeld()) {
        navigate(fileHref(fileId, workspaceId, { t: command.position }), {
          state: PLAY_NOW,
        });
        return;
      }
      // Otherwise audio plays in the bar, over whatever is on screen.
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

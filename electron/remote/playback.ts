// The desktop's playback as paired phones see and drive it (#851). The
// renderer reports every change (remote_playback_report) and main keeps only
// the last report, as theme.ts keeps the colors; a phone's command goes to the
// renderer as the remote:playback-command event, which runs it on whatever
// owns the OS media session there.
import type {
  PlaybackReport,
  PlaybackState,
  RemotePlaybackCommandEvent,
} from "../../shared/ipc/schema.js";

export interface RemotePlaybackOptions {
  /** Sends the event to the main window's renderer. */
  emit: (event: RemotePlaybackCommandEvent) => void;
  /** Brings the main window up, for a video asked to play on this PC. */
  reveal: () => void;
  now?: () => number;
}

export interface RemotePlayback {
  report(report: PlaybackReport): void;
  /** The renderer went away (a reload, a crash): nothing to show or drive
   *  until it reports again. */
  reset(): void;
  /** The state now, or null while there is no renderer to ask. A file outside
   *  `shared` is left unnamed. */
  state(shared: readonly string[]): PlaybackState | null;
  /** Hands the command to the renderer; null while there is none. Returns the
   *  `seq` it was sent at: only a later state can be its answer. */
  command(
    command: RemotePlaybackCommandEvent["command"],
    device: string,
  ): number | null;
}

export function createRemotePlayback(o: RemotePlaybackOptions): RemotePlayback {
  const now = o.now ?? Date.now;
  let last: PlaybackReport | null = null;
  let seq = 0;
  return {
    report: (report) => {
      last = report;
      seq++;
    },
    reset: () => {
      last = null;
    },
    state: (shared) => {
      if (!last) return null;
      const at = now();
      const hidden =
        last.file !== null && !shared.includes(last.file.workspaceId);
      return {
        ...last,
        file: hidden ? null : last.file,
        title: hidden ? null : last.title,
        position: runOn(last, at),
        at,
        seq,
        hidden,
      };
    },
    command: (command, device) => {
      if (!last) return null;
      // Only a video needs to be seen; audio plays in the bar either way, and
      // the other commands leave the window as it is.
      if (command.type === "play_file" && command.kind === "video") o.reveal();
      o.emit({ command, device });
      return seq;
    },
  };
}

/** Where the reported position has run on to by `at`, within the length. */
function runOn(r: PlaybackReport, at: number): number | null {
  if (r.position === null || !r.playing) return r.position;
  const moved = r.position + (Math.max(0, at - r.at) / 1000) * r.rate;
  return r.duration === null ? moved : Math.min(r.duration, moved);
}

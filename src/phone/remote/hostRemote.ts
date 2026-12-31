// The calls behind the phone's remote for the host's playback (#851), and
// what their failures mean on screen. The channels are the host's own
// (host_get, playback_get, playback_command), not the desktop's IPC.
import type { PlaybackCommand, PlaybackState } from "@shared/ipc/schema";
import type { Bridge } from "@/ipc/client";
import { HttpError, NotSharedError } from "../bridge";

export interface HostInfo {
  name: string;
  playbackControl: boolean;
}

const bridge = () => (window as unknown as { api: Bridge }).api;

export const getHostInfo = () => bridge().invoke<HostInfo>("host_get");
export const getPlayback = () => bridge().invoke<PlaybackState>("playback_get");
/** Offline, a command fails. react-query would hold it back and run it once the
 *  phone is online again, playing on the PC long after the tap. */
export const SEND_NETWORK_MODE = "always";

/** Answers with the state's seq the command was sent at. */
export const sendPlayback = (command: PlaybackCommand) =>
  bridge().invoke<number>("playback_command", command);

/** Why the remote cannot show the host's playback. */
export type RemoteProblem = "offline" | "notAllowed" | "notReady";

export function problemOf(error: unknown): RemoteProblem {
  // 404: the setting is off (or the host predates the remote).
  if (error instanceof NotSharedError) return "notAllowed";
  // 503: the desktop's page is loading, or remote access was just turned off.
  if (error instanceof HttpError && error.status === 503) return "notReady";
  return "offline";
}

/** Where the host's position has run on to `now`, from the answer received
 *  at `receivedAt` (both the phone's clock, so the clocks need not agree). */
export function positionAt(
  state: Pick<PlaybackState, "position" | "playing" | "rate" | "duration">,
  receivedAt: number,
  now: number,
): number | null {
  if (state.position === null || !state.playing) return state.position;
  const moved =
    state.position + (Math.max(0, now - receivedAt) / 1000) * state.rate;
  return state.duration === null ? moved : Math.min(state.duration, moved);
}

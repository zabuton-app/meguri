import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PlaybackCommand, PlaybackState } from "@shared/ipc/schema";
import {
  getPlayback,
  problemOf,
  SEND_NETWORK_MODE,
  sendPlayback,
} from "./hostRemote";
import type { PlaybackView } from "./remoteContext";

export const PLAYBACK_KEY = ["playback_get"] as const;

/** How long a command's look is kept when the host's next state does not
 *  answer it (a pause of what was paused already). */
export const PENDING_MS = 3000;

/** What a command changes, shown before the host says so. */
function patchOf(command: PlaybackCommand): Partial<PlaybackState> {
  switch (command.type) {
    case "play":
      return { playing: true };
    case "pause":
      return { playing: false };
    case "seek":
      return { position: command.position };
    case "volume":
      return { volume: command.volume, muted: false };
    case "muted":
      return { muted: command.muted };
    default:
      return {};
  }
}

interface Pending {
  patch: Partial<PlaybackState>;
  /** The host's seq when it got the command; null until it says. Only a later
   *  state is the answer: one after the phone's own last may still be the
   *  answer to the command before. */
  seq: number | null;
  sentAt: number;
}

/**
 * The host's playback, asked again every `intervalMs` while the page is
 * shown (react-query stops in the background) and not at all once the host
 * says it does not allow control.
 */
export function usePlaybackView(intervalMs: number): PlaybackView {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: PLAYBACK_KEY,
    queryFn: getPlayback,
    // Offline it fails at once and says so, rather than waiting unseen.
    networkMode: "always",
    refetchInterval: (query) =>
      query.state.error && problemOf(query.state.error) === "notAllowed"
        ? false
        : intervalMs,
    retry: false,
  });
  const [pending, setPending] = useState<Pending | null>(null);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => setPending(null), PENDING_MS);
    return () => clearTimeout(timer);
  }, [pending]);
  const mutation = useMutation({
    mutationFn: sendPlayback,
    networkMode: SEND_NETWORK_MODE,
    onSettled: () => void qc.invalidateQueries({ queryKey: PLAYBACK_KEY }),
  });

  const data = q.data;
  const shown =
    pending && data && (pending.seq === null || data.seq <= pending.seq)
      ? pending
      : null;
  return {
    state: data && shown ? { ...data, ...shown.patch } : data,
    receivedAt:
      shown && "position" in shown.patch ? shown.sentAt : q.dataUpdatedAt,
    problem: q.error ? problemOf(q.error) : null,
    send: (command) => {
      if (data)
        setPending({
          patch: patchOf(command),
          seq: null,
          sentAt: Date.now(),
        });
      // Called for the last command only, so the seq is that one's.
      mutation.mutate(command, {
        onSuccess: (seq) => setPending((p) => p && { ...p, seq }),
      });
    },
    retry: () => void q.refetch(),
  };
}

// The phone's remote for the host's playback (#851), shared by its entry
// points (the file view, the long-press menu), the mini bar and the screen.
import { createContext, useContext } from "react";
import type { PlaybackCommand, PlaybackState } from "@shared/ipc/schema";
import type { HostInfo, RemoteProblem } from "./hostRemote";

export interface RemoteValue {
  /** The host's name and switch; null until known, and on a host without
   *  the remote. */
  host: HostInfo | null;
  /** The host's name, or a stand-in until it is known. */
  hostName: string;
  /** Plays a file of the host's own on the host, then opens the remote. */
  playOnPc: (
    file: { workspaceId: string; fileId: number },
    position?: number,
  ) => void;
  openRemote: () => void;
  /** Since a file was played on the host from this page: the mini bar shows. */
  active: boolean;
}

export const RemoteContext = createContext<RemoteValue | null>(null);

export function useRemote(): RemoteValue {
  const value = useContext(RemoteContext);
  if (!value) throw new Error("useRemote must be used within RemoteProvider");
  return value;
}

/** What the remote shows: the last state with the commands not yet answered
 *  laid over it, and why it cannot show more. */
export interface PlaybackView {
  state: PlaybackState | undefined;
  /** The phone's time the state is from, to run its position on. */
  receivedAt: number;
  problem: RemoteProblem | null;
  send: (command: PlaybackCommand) => void;
  retry: () => void;
}

import type { RemoteAccessConfig } from "../core/appConfig.js";
import type { PeerView, SharedPeer } from "../../shared/ipc/schema.js";

type ShareConfig = Pick<RemoteAccessConfig, "shareAll" | "sharedWorkspaceIds">;

/**
 * The part of the host's peers a phone may see. A PC's All and collections span
 * every workspace in its record, so they are offered only when all are checked.
 */
export function sharedPeers(
  config: ShareConfig,
  peers: readonly PeerView[],
  enabled: boolean,
): SharedPeer[] {
  if (!enabled) return [];
  const checked = new Set(config.sharedWorkspaceIds);
  const result: SharedPeer[] = [];
  for (const full of peers) {
    const peer: SharedPeer = {
      id: full.id,
      name: full.name,
      status: full.status,
      allId: full.allId,
      workspaces: full.workspaces,
      collections: full.collections,
    };
    if (peer.workspaces.length === 0) continue;
    if (config.shareAll) {
      result.push(peer);
      continue;
    }
    const workspaces = peer.workspaces.filter((w) => checked.has(w.id));
    if (workspaces.length === 0) continue;
    const whole = workspaces.length === peer.workspaces.length;
    result.push({
      ...peer,
      workspaces,
      allId: whole ? peer.allId : null,
      collections: whole ? peer.collections : [],
    });
  }
  return result;
}

/** Whether a phone may address `id`: a listed workspace, All or collection. */
export function peerTargetShared(
  peers: readonly SharedPeer[],
  id: string,
): boolean {
  return peers.some(
    (p) =>
      p.allId === id ||
      p.workspaces.some((w) => w.id === id) ||
      p.collections.some((c) => c.id === id),
  );
}

// Writers of the peers settings. Each goes through updateConfig() and changes
// only peers, so it cannot revert another owner's fields.
import {
  loadConfig,
  updateConfig,
  type PeerRecord,
  type PeersConfig,
} from "../core/appConfig.js";

function updatePeers(change: (p: PeersConfig) => PeersConfig): void {
  updateConfig((c) => ({ ...c, peers: change(c.peers) }));
}

export function setPeersEnabled(on: boolean): void {
  updatePeers((p) => ({ ...p, enabled: on }));
}

/** Replaces the peer with the same id, or adds it. */
export function upsertPeer(peer: PeerRecord): void {
  updatePeers((p) => ({
    ...p,
    items: p.items.some((i) => i.id === peer.id)
      ? p.items.map((i) => (i.id === peer.id ? peer : i))
      : [...p.items, peer],
  }));
}

/** Whether the peer existed. */
export function removePeer(id: string): boolean {
  let existed = false;
  updatePeers((p) => {
    existed = p.items.some((i) => i.id === id);
    return { ...p, items: p.items.filter((i) => i.id !== id) };
  });
  return existed;
}

export function patchPeer(
  id: string,
  patch: Partial<Omit<PeerRecord, "id">>,
): void {
  updatePeers((p) => ({
    ...p,
    items: p.items.map((i) => (i.id === id ? { ...i, ...patch } : i)),
  }));
}

export function findPeerByFingerprint(fp: string): PeerRecord | null {
  return loadConfig().peers.items.find((i) => i.fingerprint === fp) ?? null;
}

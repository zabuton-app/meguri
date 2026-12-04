// The "Other PCs" channels: the switch, pairing, and the stored peers. What
// leaves main is PeersState, which carries no token, address or fingerprint.
import { app, dialog } from "electron";
import os from "node:os";
import type { PeerRecord } from "../core/appConfig.js";
import { handle } from "../core/ipcHandler.js";
import type { Workspaces } from "../core/workspaces.js";
import { downloadPeerFile } from "../peers/download.js";
import { patchPeer, removePeer, setPeersEnabled } from "../peers/config.js";
import { unsharePeer } from "../remote/config.js";
import type { PeerMonitor } from "../peers/monitor.js";
import { addPeer, inspectPeerCode } from "../peers/pairPeer.js";
import type { TokenCipher } from "../peers/tokenCipher.js";
import type { PeersState, PeerView } from "../../shared/ipc/schema.js";
import {
  ALL_ID,
  collectionIdOf,
  collectionTarget,
  remoteWorkspaceId,
} from "../../shared/workspaceIds.js";
import type { IpcContext } from "./context.js";

const MAX_PEER_NAME = 64;

/** Whether the stored peers name the workspace `hostId` of `peerId` (ALL_ID: two or more). */
export function sharesWorkspace(
  peers: PeerRecord[],
  remote: { peerId: string; hostId: string },
): boolean {
  const peer = peers.find((p) => p.id === remote.peerId);
  if (!peer) return false;
  const collectionId = collectionIdOf(remote.hostId);
  if (collectionId !== null)
    return peer.collections.some((c) => c.id === collectionId);
  return remote.hostId === ALL_ID
    ? peer.workspaces.length >= 2
    : peer.workspaces.some((w) => w.id === remote.hostId);
}

/** What the handlers need; a narrow view so they test without Electron. */
export interface PeersIpcDeps {
  ws: Pick<Workspaces, "activeId" | "leaveRemote">;
  emit: (channel: string, payload: unknown) => void;
  list: () => PeerRecord[];
  enabled: () => boolean;
  /** Drops a removed peer's client. */
  forget: (peerId: string) => void;
  monitor: Pick<
    PeerMonitor,
    "start" | "stop" | "check" | "status" | "client" | "report"
  >;
  cipher: TokenCipher;
}

/** The stored PCs as the renderer and the phone see them. */
export function peerViews(
  items: readonly PeerRecord[],
  status: (id: string) => PeerView["status"],
): PeerView[] {
  return items.map((p) => ({
    id: p.id,
    name: p.name,
    status: status(p.id),
    lastConnectedAt: p.lastConnectedAt,
    collapsed: p.collapsed,
    allId: p.workspaces.length >= 2 ? remoteWorkspaceId(p.id, ALL_ID) : null,
    workspaces: p.workspaces.map((w) => ({
      id: remoteWorkspaceId(p.id, w.id),
      name: w.name,
      ...(w.emoji ? { emoji: w.emoji } : {}),
    })),
    collections: p.collections.map((c) => ({
      id: remoteWorkspaceId(p.id, collectionTarget(c.id)),
      name: c.name,
      ...(c.emoji ? { emoji: c.emoji } : {}),
      locked: c.locked,
      count: c.count,
    })),
  }));
}

export function peersState(deps: PeersIpcDeps): PeersState {
  const items = deps.list();
  return {
    enabled: deps.enabled(),
    // A token sealed as plain text stays so even once the keychain works.
    encrypted:
      deps.cipher.encrypted() && items.every((p) => p.token.scheme !== "plain"),
    thisName: os.hostname(),
    peers: peerViews(items, (id) => deps.monitor.status(id)),
  };
}

/** leaveRemote(), telling the renderer when the active workspace moved. */
function leave(deps: PeersIpcDeps, peerId?: string): void {
  const before = deps.ws.activeId;
  deps.ws.leaveRemote(peerId);
  if (deps.ws.activeId !== before)
    deps.emit("workspace:changed", { activeId: deps.ws.activeId });
}

function changed(deps: PeersIpcDeps): PeersState {
  deps.emit("peers:changed", undefined);
  return peersState(deps);
}

export function registerPeerHandlers(ctx: IpcContext): void {
  const deps: PeersIpcDeps = {
    ws: ctx.ws,
    emit: ctx.emit,
    list: ctx.peers.list,
    enabled: ctx.peers.enabled,
    forget: ctx.peers.forget,
    monitor: ctx.peers.monitor,
    cipher: ctx.peers.cipher,
  };

  handle("peers_get", () => peersState(deps));

  handle("peers_set_enabled", ({ enabled }) => {
    setPeersEnabled(enabled);
    if (enabled) {
      deps.monitor.start();
    } else {
      deps.monitor.stop();
      leave(deps);
    }
    return changed(deps);
  });

  handle("peer_code_inspect", ({ code }) => inspectPeerCode(code, Date.now()));

  handle("peer_add", async ({ code, thisName, replaceId }) => {
    // The UI offers Add only while on; no connection goes out while off.
    if (!deps.enabled()) throw new Error("Connecting to other PCs is off");
    const result = await addPeer({
      text: code,
      thisName,
      replaceId,
      cipher: deps.cipher,
      now: Date.now(),
    });
    if (result.ok) {
      deps.emit("peers:changed", undefined);
      // The monitor has not seen it yet: "checking" until this settles. Fresh:
      // a check started before the pairing would answer for the old token.
      void deps.monitor.check(result.peerId, true);
    }
    return result;
  });

  handle("peer_rename", ({ id, name }) => {
    const trimmed = name.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_PEER_NAME)
      throw new Error(`A PC name is 1 to ${MAX_PEER_NAME} characters`);
    patchPeer(id, { name: trimmed });
    return changed(deps);
  });

  handle("peer_remove", ({ id }) => {
    // First, so nothing calls the peer while it is being removed.
    leave(deps, id);
    unsharePeer(id);
    removePeer(id);
    deps.forget(id);
    return changed(deps);
  });

  handle("peer_check", async ({ id }) => {
    // The monitor sends peers:changed itself when the status moves.
    await deps.monitor.check(id);
    return peersState(deps);
  });

  handle("peer_file_download", (input) =>
    downloadPeerFile(
      {
        peers: deps.list,
        client: (id) => deps.monitor.client(id),
        report: (id, failure) => deps.monitor.report(id, failure),
        downloadsDir: () => app.getPath("downloads"),
        chooseFile: async (defaultPath) => {
          const res = await dialog.showSaveDialog(
            ctx.mainWindow() ?? undefined!,
            { title: "Save file", defaultPath },
          );
          return res.canceled || !res.filePath ? null : res.filePath;
        },
      },
      input,
    ),
  );

  handle("peer_set_collapsed", ({ id, collapsed }) => {
    patchPeer(id, { collapsed });
    return changed(deps);
  });
}

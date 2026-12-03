// Saves a file of a peer's host to disk. Main does it, not the renderer: the
// host's media server wants the auth header, and main owns the save dialog and
// the stream.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { parseRemoteWorkspaceId } from "../../shared/workspaceIds.js";
import type { PeerRecord } from "../core/appConfig.js";
import {
  DEFAULT_RESPONSE_TIMEOUT_MS,
  PeerError,
  type PeerClient,
  type PeerFailure,
} from "./client.js";
import { peerMediaPath } from "./media.js";

export interface PeerDownloadDeps {
  peers: () => PeerRecord[];
  client: (peerId: string) => PeerClient | null;
  report: (peerId: string, failure: PeerFailure) => void;
  /** The save dialog: the chosen path, or null when cancelled. */
  chooseFile: (defaultPath: string) => Promise<string | null>;
  downloadsDir: () => string;
  /** How long the body may stall before the download gives up. */
  idleTimeoutMs?: number;
}

export async function downloadPeerFile(
  deps: PeerDownloadDeps,
  input: { workspaceId: string; fileId: number; name: string },
): Promise<{ saved: boolean }> {
  const remote = parseRemoteWorkspaceId(input.workspaceId);
  const peer = remote && deps.peers().find((p) => p.id === remote.peerId);
  const upstream =
    remote && peerMediaPath(remote.hostId, "download", String(input.fileId));
  if (!remote || !peer || !upstream)
    throw new Error("Not a file of another PC");

  const client = deps.client(remote.peerId);
  if (!client) throw new Error(`${peer.name} is not connected`);

  const dest = await deps.chooseFile(
    path.join(deps.downloadsDir(), path.basename(input.name)),
  );
  if (!dest) return { saved: false };

  let res;
  try {
    res = await client.media(upstream, {});
  } catch (e) {
    if (e instanceof PeerError) deps.report(remote.peerId, e.failure);
    throw new Error(`${peer.name} did not answer`, { cause: e });
  }
  const status = res.statusCode ?? 502;
  if (status < 200 || status >= 300) {
    res.destroy();
    if (status === 401) deps.report(remote.peerId, "unauthorized");
    throw new Error(
      status === 404
        ? `${peer.name} no longer has this file`
        : `${peer.name} refused the download (${status})`,
    );
  }

  // Beside the target so the rename stays on one volume.
  const temp = path.join(
    path.dirname(dest),
    `.${path.basename(dest)}.${crypto.randomBytes(4).toString("hex")}.part`,
  );
  // The client's wait ends with the headers; without this a host that goes
  // to sleep mid-file would leave the download waiting forever.
  const idle = deps.idleTimeoutMs ?? DEFAULT_RESPONSE_TIMEOUT_MS;
  res.setTimeout(idle, () => res.destroy(new PeerError("timeout")));
  const out = fs.createWriteStream(temp);
  // A disk error is this PC's and keeps its own message; a stall or a dropped
  // connection is the host's. The pipeline then fails the other stream with
  // the same error, so the side that failed first is the one that counts.
  let failedFirst: "host" | "disk" | null = null;
  res.once("error", () => (failedFirst ??= "host"));
  out.once("error", () => (failedFirst ??= "disk"));
  try {
    await pipeline(res, out);
    await fs.promises.rename(temp, dest);
  } catch (e) {
    res.destroy();
    await fs.promises.rm(temp, { force: true });
    if (failedFirst !== "host") throw e;
    deps.report(remote.peerId, e instanceof PeerError ? e.failure : "offline");
    throw new Error(`${peer.name} stopped sending the file`, { cause: e });
  }
  return { saved: true };
}

// Writers of the remote-access settings. Each goes through updateConfig() and
// changes only remoteAccess, so it cannot revert another owner's fields.
import {
  loadConfig,
  updateConfig,
  type RemoteAccessConfig,
  type RemoteDevice,
} from "../core/appConfig.js";
import { parseRemoteWorkspaceId } from "../../shared/workspaceIds.js";

/** lastSeenAt moves on at most this often, so a busy phone is not a write per request. */
export const TOUCH_INTERVAL_SECONDS = 60;

function updateRemote(
  change: (r: RemoteAccessConfig) => RemoteAccessConfig,
): void {
  updateConfig((c) => ({ ...c, remoteAccess: change(c.remoteAccess) }));
}

export function setRemoteAccess(
  patch: Partial<
    Pick<
      RemoteAccessConfig,
      | "enabled"
      | "tailscaleCert"
      | "playbackControl"
      | "port"
      | "shareAll"
      | "sharedWorkspaceIds"
    >
  >,
): RemoteAccessConfig {
  updateRemote((r) => ({ ...r, ...patch }));
  return loadConfig().remoteAccess;
}

export function addDevice(device: RemoteDevice): void {
  updateRemote((r) => ({ ...r, devices: [...r.devices, device] }));
}

/** Whether the device existed. */
export function revokeDevice(id: string): boolean {
  let existed = false;
  updateRemote((r) => {
    existed = r.devices.some((d) => d.id === id);
    return { ...r, devices: r.devices.filter((d) => d.id !== id) };
  });
  return existed;
}

/** Records when and from where a device connected. Writes only when the
 *  address changed or the interval passed. */
export function touchDevice(id: string, now: number, address: string): void {
  updateRemote((r) => ({
    ...r,
    devices: r.devices.map((d) =>
      d.id === id && touchDue(d, now, address)
        ? { ...d, lastSeenAt: now, lastAddress: address }
        : d,
    ),
  }));
}

export function touchDue(
  device: Pick<RemoteDevice, "lastSeenAt" | "lastAddress">,
  now: number,
  address: string,
): boolean {
  return (
    device.lastSeenAt === null ||
    device.lastAddress !== address ||
    now - device.lastSeenAt >= TOUCH_INTERVAL_SECONDS
  );
}

export function unshareWorkspace(id: string): void {
  updateRemote((r) => ({
    ...r,
    sharedWorkspaceIds: r.sharedWorkspaceIds.filter((w) => w !== id),
  }));
}

/** Drops a removed PC's workspaces from the share set: its ID is the one it
 *  was paired with, and pairing it again would otherwise share them again
 *  without the user's say. */
export function unsharePeer(peerId: string): void {
  updateRemote((r) => ({
    ...r,
    sharedWorkspaceIds: r.sharedWorkspaceIds.filter(
      (w) => parseRemoteWorkspaceId(w)?.peerId !== peerId,
    ),
  }));
}

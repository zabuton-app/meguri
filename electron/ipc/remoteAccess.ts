import QRCode from "qrcode";
import type {
  RemoteAccessState,
  RemotePairing,
  RemoteTheme,
} from "../../shared/ipc/schema.js";
import { loadConfig } from "../core/appConfig.js";
import { handle } from "../core/ipcHandler.js";
import type { Workspaces } from "../core/workspaces.js";
import { revokeDevice, setRemoteAccess } from "../remote/config.js";
import type { PairingCodes } from "../remote/pairing.js";
import { listenAddresses, type ListenAddress } from "../remote/ranges.js";
import type { RemoteServer } from "../remote/server.js";
import type { IpcContext } from "./context.js";

/** What the handlers need; a narrow view so they test without Electron. */
export interface RemoteIpcDeps {
  ws: Pick<Workspaces, "list">;
  remote: Pick<RemoteServer, "apply" | "dropDevice" | "status" | "fingerprint">;
  pairing: PairingCodes;
  theme: { set(t: RemoteTheme): void };
  addresses?: () => ListenAddress[];
}

export function remoteAccessState(deps: RemoteIpcDeps): RemoteAccessState {
  const { enabled, port, sharedWorkspaceIds, devices } =
    loadConfig().remoteAccess;
  return {
    enabled,
    port,
    sharedWorkspaceIds,
    listening: deps.remote.status(),
    fingerprint: deps.remote.fingerprint(),
    // The token hash stays in main.
    devices: devices.map((d) => ({
      id: d.id,
      name: d.name,
      createdAt: d.createdAt,
      lastSeenAt: d.lastSeenAt,
    })),
  };
}

export async function remoteAccessSet(
  deps: RemoteIpcDeps,
  patch: {
    enabled?: boolean;
    port?: number;
    sharedWorkspaceIds?: string[];
  },
): Promise<RemoteAccessState> {
  const next = { ...patch };
  if (next.sharedWorkspaceIds) {
    const existing = new Set(deps.ws.list().map((w) => w.id));
    next.sharedWorkspaceIds = next.sharedWorkspaceIds.filter((id) =>
      existing.has(id),
    );
  }
  setRemoteAccess(next);
  await deps.remote.apply();
  return remoteAccessState(deps);
}

export async function remotePairingStart(
  deps: RemoteIpcDeps,
): Promise<RemotePairing> {
  const { enabled, port } = loadConfig().remoteAccess;
  const fingerprint = deps.remote.fingerprint();
  const bound = new Set(
    deps.remote
      .status()
      .filter((l) => l.error === null)
      .map((l) => l.address),
  );
  if (!enabled || fingerprint === null || bound.size === 0)
    throw new Error("Remote access is not listening");
  const reachable = (deps.addresses ?? listenAddresses)().filter(
    (a) => !a.linkLocal && bound.has(a.address),
  );
  if (reachable.length === 0)
    throw new Error("No address a phone can reach is listening");
  const { secret, expiresAt } = deps.pairing.start();
  const codes = await Promise.all(
    reachable.map(async (a) => {
      const host = a.family === 6 ? `[${a.address}]` : a.address;
      const url = `https://${host}:${port}/pair#${secret}`;
      return {
        address: a.address,
        url,
        qr: await QRCode.toDataURL(url),
        tailscale: a.tailscale,
      };
    }),
  );
  return { expiresAt, fingerprint, codes };
}

export function remoteDeviceRevoke(
  deps: RemoteIpcDeps,
  id: string,
): RemoteAccessState {
  revokeDevice(id);
  deps.remote.dropDevice(id);
  // From the stored settings, not revokeDevice's result: a failed write is
  // only logged, and the list must then still show the device.
  return remoteAccessState(deps);
}

export function registerRemoteAccessHandlers(ctx: IpcContext): void {
  const deps: RemoteIpcDeps = {
    ws: ctx.ws,
    remote: ctx.remote,
    pairing: ctx.pairing,
    theme: ctx.remoteTheme,
  };
  handle("remote_access_get", () => remoteAccessState(deps));
  handle("remote_access_set", (patch) => remoteAccessSet(deps, patch));
  handle("remote_pairing_start", () => remotePairingStart(deps));
  handle("remote_device_revoke", ({ id }) => remoteDeviceRevoke(deps, id));
  handle("remote_theme_report", (theme) => deps.theme.set(theme));
}

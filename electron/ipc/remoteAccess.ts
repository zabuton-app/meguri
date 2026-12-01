import QRCode from "qrcode";
import type {
  RemoteAccessState,
  RemoteOpenCodes,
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
  const { enabled, port, shareAll, sharedWorkspaceIds, devices } =
    loadConfig().remoteAccess;
  return {
    enabled,
    port,
    shareAll,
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
    shareAll?: boolean;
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

/** The addresses a phone can reach now, as hosts for a URL: bound without
 *  error and not link-local. Throws while off or with none listening. */
function reachableHosts(
  deps: RemoteIpcDeps,
): { address: string; host: string; tailscale: boolean }[] {
  const { enabled } = loadConfig().remoteAccess;
  const bound = new Set(
    deps.remote
      .status()
      .filter((l) => l.error === null)
      .map((l) => l.address),
  );
  if (!enabled || deps.remote.fingerprint() === null || bound.size === 0)
    throw new Error("Remote access is not listening");
  const reachable = (deps.addresses ?? listenAddresses)().filter(
    (a) => !a.linkLocal && bound.has(a.address),
  );
  if (reachable.length === 0)
    throw new Error("No address a phone can reach is listening");
  return reachable.map((a) => ({
    address: a.address,
    host: a.family === 6 ? `[${a.address}]` : a.address,
    tailscale: a.tailscale,
  }));
}

function codesFor(
  hosts: ReturnType<typeof reachableHosts>,
  urlOf: (host: string) => string,
) {
  return Promise.all(
    hosts.map(async (h) => {
      const url = urlOf(h.host);
      return {
        address: h.address,
        url,
        qr: await QRCode.toDataURL(url),
        tailscale: h.tailscale,
      };
    }),
  );
}

export async function remotePairingStart(
  deps: RemoteIpcDeps,
): Promise<RemotePairing> {
  const hosts = reachableHosts(deps);
  const { port } = loadConfig().remoteAccess;
  const fingerprint = deps.remote.fingerprint()!;
  const { secret, expiresAt } = deps.pairing.start();
  const codes = await codesFor(
    hosts,
    (host) => `https://${host}:${port}/pair#${secret}`,
  );
  return { expiresAt, fingerprint, codes };
}

/** The phone app's address per reachable address, for a phone already paired.
 *  Carries no secret: an unpaired phone lands on the "not paired" page. */
export async function remoteOpenCodes(
  deps: RemoteIpcDeps,
): Promise<RemoteOpenCodes> {
  const hosts = reachableHosts(deps);
  const { port } = loadConfig().remoteAccess;
  return { codes: await codesFor(hosts, (host) => `https://${host}:${port}/`) };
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
  handle("remote_open_codes", () => remoteOpenCodes(deps));
  handle("remote_device_revoke", ({ id }) => remoteDeviceRevoke(deps, id));
  handle("remote_theme_report", (theme) => deps.theme.set(theme));
}

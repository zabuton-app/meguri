import os from "node:os";
import QRCode from "qrcode";
import type {
  RemoteAccessState,
  RemoteOpenCodes,
  RemotePairing,
  RemotePeerCode,
  RemoteThemeReport,
  PlaybackReport,
} from "../../shared/ipc/schema.js";
import { encodePeerCode, PEER_NAME_MAX } from "../../shared/peerCode.js";
import {
  parseRemoteWorkspaceId,
  spansEveryWorkspace,
} from "../../shared/workspaceIds.js";
import { loadConfig } from "../core/appConfig.js";
import { handle } from "../core/ipcHandler.js";
import type { Workspaces } from "../core/workspaces.js";
import { revokeDevice, setRemoteAccess } from "../remote/config.js";
import type { PairingCodes } from "../remote/pairing.js";
import { scanAddresses, type ListenAddress } from "../remote/ranges.js";
import type { RemoteServer } from "../remote/server.js";
import type { IpcContext } from "./context.js";

/** What the handlers need; a narrow view so they test without Electron. */
export interface RemoteIpcDeps {
  ws: Pick<Workspaces, "list">;
  remote: Pick<
    RemoteServer,
    | "apply"
    | "dropDevice"
    | "status"
    | "fingerprint"
    | "tailscaleCert"
    | "tailscaleBound"
  >;
  pairing: PairingCodes;
  peerPairing: PairingCodes;
  theme: { set(t: RemoteThemeReport): void };
  playback: { report(r: PlaybackReport): void };
  scan?: () => { addresses: ListenAddress[]; skipped: number };
}

export function remoteAccessState(deps: RemoteIpcDeps): RemoteAccessState {
  const {
    enabled,
    tailscaleCert,
    playbackControl,
    port,
    shareAll,
    sharedWorkspaceIds,
    devices,
  } = loadConfig().remoteAccess;
  const tc = deps.remote.tailscaleCert();
  const scan = (deps.scan ?? scanAddresses)();
  const known = new Map(scan.addresses.map((a) => [a.address, a]));
  return {
    enabled,
    tailscaleCert,
    playbackControl,
    tailscale: tc
      ? tc.status(enabled, tailscaleCert, deps.remote.tailscaleBound())
      : { reason: "off", name: null, expiresAt: null, message: null },
    port,
    shareAll,
    sharedWorkspaceIds,
    listening: deps.remote.status().map((l) => ({
      ...l,
      iface: known.get(l.address)?.iface ?? null,
      tailscale: known.get(l.address)?.tailscale ?? false,
    })),
    skipped: scan.skipped,
    fingerprint: deps.remote.fingerprint(),
    // The token hash stays in main.
    devices: devices.map((d) => ({
      id: d.id,
      name: d.name,
      createdAt: d.createdAt,
      lastSeenAt: d.lastSeenAt,
      lastAddress: d.lastAddress,
      address: d.address,
      kind: d.kind,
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
    tailscaleCert?: boolean;
    playbackControl?: boolean;
  },
): Promise<RemoteAccessState> {
  const next = { ...patch };
  if (next.sharedWorkspaceIds) {
    const existing = new Set(
      deps.ws
        .list()
        .map((w) => w.id)
        .filter((id) => !spansEveryWorkspace(id)),
    );
    // A PC's workspace stays checked only while that PC, and the workspace in
    // its stored record, exist; its row then reappears as the PC answers.
    const peers = new Map(
      loadConfig().peers.items.map((p) => [
        p.id,
        new Set(p.workspaces.map((w) => w.id)),
      ]),
    );
    next.sharedWorkspaceIds = next.sharedWorkspaceIds.filter((id) => {
      const remote = parseRemoteWorkspaceId(id);
      return remote
        ? (peers.get(remote.peerId)?.has(remote.hostId) ?? false)
        : existing.has(id);
    });
  }
  setRemoteAccess(next);
  await deps.remote.apply();
  return remoteAccessState(deps);
}

/** "Check again": the switch's first refresh may have failed on something the
 *  user has since fixed (HTTPS in the admin console, the operator setting). */
export async function remoteTailscaleCheck(
  deps: RemoteIpcDeps,
): Promise<RemoteAccessState> {
  const { enabled, tailscaleCert } = loadConfig().remoteAccess;
  const tc = deps.remote.tailscaleCert();
  if (enabled && tailscaleCert && tc) await tc.refresh();
  return remoteAccessState(deps);
}

type Host = {
  address: string;
  host: string;
  tailscale: boolean;
  trusted: boolean;
  iface: string | null;
};

/** The IP addresses a phone can reach now, as hosts for a URL: bound without
 *  error, and an interface's IPv6 one only when it has no IPv4 one (the two
 *  reach the same machine, and every phone has IPv4). The Tailscale name is
 *  reachableHosts' to add. Throws while off or with none listening. */
function listeningHosts(deps: Pick<RemoteIpcDeps, "remote" | "scan">): Host[] {
  const { enabled } = loadConfig().remoteAccess;
  const bound = new Set(
    deps.remote
      .status()
      .filter((l) => l.error === null)
      .map((l) => l.address),
  );
  if (!enabled || deps.remote.fingerprint() === null || bound.size === 0)
    throw new Error("Remote access is not listening");
  const listed = (deps.scan ?? scanAddresses)().addresses.filter((a) =>
    bound.has(a.address),
  );
  const withV4 = new Set(
    listed.filter((a) => a.family === 4).map((a) => a.iface),
  );
  const reachable = listed.filter(
    (a) => a.family === 4 || !withV4.has(a.iface),
  );
  if (reachable.length === 0)
    throw new Error("No address a phone can reach is listening");
  return reachable.map((a) => ({
    address: a.address,
    host: a.family === 6 ? `[${a.address}]` : a.address,
    tailscale: a.tailscale,
    trusted: false,
    iface: a.iface,
  }));
}

/** The IP addresses a PC code carries, for `/api/hello` to repeat to a paired
 *  PC. Empty when nothing is listening. */
export function listeningAddresses(
  deps: Pick<RemoteIpcDeps, "remote" | "scan">,
): string[] {
  try {
    return listeningHosts(deps).map((h) => h.address);
  } catch {
    return [];
  }
}

/** listeningHosts, with the Tailscale name in place of its IPs while the
 *  certificate is in use. */
function reachableHosts(deps: RemoteIpcDeps): Host[] {
  const hosts = listeningHosts(deps);
  const { tailscaleCert } = loadConfig().remoteAccess;
  // The name resolves to this machine's Tailscale addresses only, and the
  // listeners present the certificate only there, so it stands in for every
  // Tailscale entry (they would all give the same URL) and nothing else.
  // The switch too: right after it goes off, the drop may still be running.
  const usable = tailscaleCert ? deps.remote.tailscaleCert()?.usable() : null;
  if (
    !usable ||
    !deps.remote.tailscaleBound() ||
    !hosts.some((h) => h.tailscale)
  )
    return hosts;
  return [
    {
      address: usable.name,
      host: usable.name,
      tailscale: true,
      trusted: true,
      iface: null,
    },
    ...hosts.filter((h) => !h.tailscale),
  ];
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
        trusted: h.trusted,
        iface: h.iface,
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

/** The text another PC pastes to pair with this one. Carries IP addresses
 *  only: the Tailscale name would present Tailscale's certificate, not the
 *  pinned one. */
export function remotePeerCodeStart(deps: RemoteIpcDeps): RemotePeerCode {
  const hosts = listeningHosts(deps);
  const { port } = loadConfig().remoteAccess;
  const fingerprint = deps.remote.fingerprint()!;
  const { secret, expiresAt } = deps.peerPairing.start();
  // A long host name (macOS's can be) would make a code the other side
  // refuses as not a code at all.
  const name = os.hostname().slice(0, PEER_NAME_MAX);
  const code = encodePeerCode({
    v: 1,
    name,
    addresses: hosts.map((h) => h.address),
    port,
    secret,
    fingerprint,
    expiresAt,
  });
  return { code, expiresAt, name };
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
    peerPairing: ctx.peerPairing,
    theme: ctx.remoteTheme,
    playback: ctx.remotePlayback,
  };
  handle("remote_access_get", () => remoteAccessState(deps));
  handle("remote_access_set", (patch) => remoteAccessSet(deps, patch));
  handle("remote_tailscale_check", () => remoteTailscaleCheck(deps));
  handle("remote_pairing_start", () => remotePairingStart(deps));
  handle("remote_peer_code_start", () => remotePeerCodeStart(deps));
  handle("remote_open_codes", () => remoteOpenCodes(deps));
  handle("remote_device_revoke", ({ id }) => remoteDeviceRevoke(deps, id));
  handle("remote_theme_report", (theme) => deps.theme.set(theme));
  handle("remote_resume_report", (enabled) => ctx.remoteResume.set(enabled));
  handle("remote_playback_report", (report) => deps.playback.report(report));
}

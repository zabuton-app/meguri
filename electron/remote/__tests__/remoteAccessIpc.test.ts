// The handler bodies behind the remote-access channels, run without ipcMain.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { decodePeerCode } from "../../../shared/peerCode.js";
import { PairingCodes } from "../pairing.js";

let userData = "";
// What handle() registered, so a test can call a channel as the renderer does.
const ipcHandlers = vi.hoisted(
  () => new Map<string, (event: unknown, raw: unknown) => unknown>(),
);
vi.mock("electron", () => ({
  app: { getPath: () => userData },
  ipcMain: {
    handle: (channel: string, fn: (event: unknown, raw: unknown) => unknown) =>
      ipcHandlers.set(channel, fn),
  },
}));

// appConfig keeps the library it opened for the session, so each test gets a
// fresh copy of the modules.
async function fresh() {
  vi.resetModules();
  const config = await import("../config.js");
  const ipc = await import("../../ipc/remoteAccess.js");
  const app = await import("../../core/appConfig.js");
  return { config, ipc, app, pairing: new PairingCodes() };
}

const addr = (address: string, over: Record<string, unknown> = {}) => ({
  address,
  family: 4 as const,
  tailscale: false,
  iface: "eth0",
  ...over,
});

const setTheme = vi.fn();

function makeDeps(
  pairing: unknown,
  opts: {
    workspaces?: string[];
    status?: { address: string; error: string | null }[];
    addresses?: ReturnType<typeof addr>[];
    skipped?: number;
    fingerprint?: string | null;
    /** The ts.net name of a usable Tailscale certificate. */
    tsName?: string | null;
    tailscaleBound?: boolean;
  } = {},
) {
  const tsCert = {
    usable: vi.fn(() => (opts.tsName ? { name: opts.tsName } : null)),
    refresh: vi.fn(async () => {}),
    status: vi.fn(
      (remoteOn: boolean, wanted: boolean, bound: boolean) =>
        ({
          reason: "waiting",
          name: null,
          expiresAt: null,
          message: `${remoteOn}:${wanted}:${bound}`,
        }) as const,
    ),
  };
  const remote = {
    apply: vi.fn(async () => {}),
    dropDevice: vi.fn(),
    status: () => opts.status ?? [],
    fingerprint: () => opts.fingerprint ?? null,
    tailscaleCert: () => tsCert,
    tailscaleBound: () => opts.tailscaleBound ?? false,
  };
  const peerPairing = new PairingCodes();
  return {
    remote,
    tsCert,
    peerPairing,
    deps: {
      ws: { list: () => (opts.workspaces ?? []).map((id) => ({ id })) },
      remote,
      pairing,
      peerPairing,
      theme: { set: setTheme },
      scan: () => ({
        addresses: opts.addresses ?? [],
        skipped: opts.skipped ?? 0,
      }),
    } as never,
  };
}

beforeEach(() => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-remote-ipc-"));
});

afterEach(() => {
  fs.rmSync(userData, { recursive: true, force: true });
});

describe("remote access IPC handlers", () => {
  it("removing a workspace unshares it, and adding it again stays unshared", async () => {
    const { config, app } = await fresh();
    config.setRemoteAccess({ sharedWorkspaceIds: ["a", "b"] });
    // What workspace_remove does once the workspace is gone.
    config.unshareWorkspace("a");
    expect(app.loadConfig().remoteAccess.sharedWorkspaceIds).toEqual(["b"]);
    // The same folder gives the same ID; nothing re-shares it.
    expect(app.loadConfig().remoteAccess.sharedWorkspaceIds).not.toContain("a");
  });

  it("workspace_remove calls unshareWorkspace", () => {
    const src = fs.readFileSync(
      path.join(__dirname, "../../ipc/workspaces.ts"),
      "utf8",
    );
    expect(src).toMatch(/unshareWorkspace\(id\);[\s\S]*ws\.remove\(p\)/);
  });

  it("pairing codes bracket IPv6 and name each address's interface", async () => {
    const { ipc, config, pairing } = await fresh();
    config.setRemoteAccess({ enabled: true, port: 50000 });
    const addresses = [
      addr("192.168.1.5"),
      addr("fd00::5", { family: 6, iface: "eth1" }),
    ];
    const { deps } = makeDeps(pairing, {
      status: addresses.map((a) => ({ address: a.address, error: null })),
      addresses,
      fingerprint: "AA:BB",
    });
    const res = await ipc.remotePairingStart(deps);
    expect(res.fingerprint).toBe("AA:BB");
    expect(res.codes.map((c) => c.address)).toEqual(["192.168.1.5", "fd00::5"]);
    expect(res.codes[0].url).toMatch(
      /^https:\/\/192\.168\.1\.5:50000\/pair#[\w-]+$/,
    );
    expect(res.codes[1].url).toMatch(/^https:\/\/\[fd00::5\]:50000\/pair#/);
    expect(res.codes.map((c) => c.iface)).toEqual(["eth0", "eth1"]);
    expect(res.codes[0].qr).toMatch(/^data:image\/png;base64,/);
    const secret = res.codes[0].url.split("#")[1];
    expect(pairing.redeem(secret)).toBe(true);
  });

  it("the PC code names the listening IPs, the port, the fingerprint and the host", async () => {
    const { ipc, config, pairing } = await fresh();
    config.setRemoteAccess({ enabled: true, port: 50000, tailscaleCert: true });
    const addresses = [
      addr("192.168.1.5"),
      addr("100.64.0.9", { tailscale: true, iface: "tailscale0" }),
      addr("fd00::5", { family: 6, iface: "eth1" }),
    ];
    const { deps, peerPairing } = makeDeps(pairing, {
      status: addresses.map((a) => ({ address: a.address, error: null })),
      addresses,
      fingerprint: "AA:BB",
      // A usable Tailscale certificate: its name must still stay out.
      tsName: "arch-desk.taila770d4.ts.net",
      tailscaleBound: true,
    });
    const res = ipc.remotePeerCodeStart(deps);
    expect(res.name).toBe(os.hostname().slice(0, 64));
    const decoded = decodePeerCode(res.code);
    if (!decoded.ok) throw new Error("not decodable");
    expect(decoded.code).toMatchObject({
      v: 1,
      name: os.hostname().slice(0, 64),
      addresses: ["192.168.1.5", "100.64.0.9", "fd00::5"],
      port: 50000,
      fingerprint: "AA:BB",
      expiresAt: res.expiresAt,
    });
    expect(res.code).not.toContain("ts.net");
    expect(peerPairing.redeem(decoded.code.secret)).toBe(true);
    // The phone code is a separate secret.
    expect(pairing.redeem(decoded.code.secret)).toBe(false);
  });

  it("the PC code cuts a long host name, so it still decodes", async () => {
    const hostname = vi.spyOn(os, "hostname").mockReturnValue("m".repeat(90));
    try {
      const { ipc, config, pairing } = await fresh();
      config.setRemoteAccess({ enabled: true, port: 50000 });
      const addresses = [addr("192.168.1.5")];
      const { deps } = makeDeps(pairing, {
        status: [{ address: "192.168.1.5", error: null }],
        addresses,
        fingerprint: "AA:BB",
      });
      const res = ipc.remotePeerCodeStart(deps);
      const decoded = decodePeerCode(res.code);
      expect(decoded.ok && decoded.code.name).toBe("m".repeat(64));
      expect(res.name).toBe("m".repeat(64));
    } finally {
      hostname.mockRestore();
    }
  });

  it("the PC code is refused while off", async () => {
    const { ipc, pairing } = await fresh();
    const { deps } = makeDeps(pairing, { fingerprint: "AA" });
    expect(() => ipc.remotePeerCodeStart(deps)).toThrow(
      "Remote access is not listening",
    );
  });

  it("open codes give the app's URL per reachable address, with no secret", async () => {
    const { ipc, config, pairing } = await fresh();
    config.setRemoteAccess({ enabled: true, port: 50000 });
    const addresses = [
      addr("192.168.1.5"),
      addr("fd00::5", { family: 6, iface: "eth1" }),
    ];
    const { deps } = makeDeps(pairing, {
      status: addresses.map((a) => ({ address: a.address, error: null })),
      addresses,
      fingerprint: "AA:BB",
    });
    const res = await ipc.remoteOpenCodes(deps);
    expect(res.codes.map((c) => c.url)).toEqual([
      "https://192.168.1.5:50000/",
      "https://[fd00::5]:50000/",
    ]);
    expect(res.codes[0].qr).toMatch(/^data:image\/png;base64,/);
  });

  it("open codes are refused while off", async () => {
    const { ipc, pairing } = await fresh();
    const { deps } = makeDeps(pairing, {
      status: [{ address: "192.168.1.5", error: null }],
      addresses: [addr("192.168.1.5")],
      fingerprint: "AA",
    });
    await expect(ipc.remoteOpenCodes(deps)).rejects.toThrow(
      "Remote access is not listening",
    );
  });

  it("open codes are refused when nothing is bound, and never start a pairing", async () => {
    const { ipc, config, pairing } = await fresh();
    config.setRemoteAccess({ enabled: true });
    const start = vi.spyOn(pairing, "start");
    const { deps } = makeDeps(pairing, {
      status: [{ address: "192.168.1.5", error: "EADDRINUSE" }],
      addresses: [addr("192.168.1.5")],
      fingerprint: "AA",
    });
    await expect(ipc.remoteOpenCodes(deps)).rejects.toThrow(
      "Remote access is not listening",
    );
    expect(start).not.toHaveBeenCalled();
  });

  it("an interface's IPv6 address is left out when it has an IPv4 one", async () => {
    const { ipc, config, pairing } = await fresh();
    config.setRemoteAccess({ enabled: true, port: 50000 });
    const addresses = [addr("192.168.1.5"), addr("fd00::5", { family: 6 })];
    const { deps } = makeDeps(pairing, {
      status: addresses.map((a) => ({ address: a.address, error: null })),
      addresses,
      fingerprint: "AA",
    });
    const res = await ipc.remoteOpenCodes(deps);
    expect(res.codes.map((c) => c.address)).toEqual(["192.168.1.5"]);
  });

  it("open codes are refused when no listed address is bound", async () => {
    const { ipc, config, pairing } = await fresh();
    config.setRemoteAccess({ enabled: true });
    // Still bound from before the interface went away.
    const { deps } = makeDeps(pairing, {
      status: [{ address: "192.168.9.9", error: null }],
      addresses: [],
      fingerprint: "AA",
    });
    await expect(ipc.remoteOpenCodes(deps)).rejects.toThrow(
      "No address a phone can reach is listening",
    );
  });

  it("pairing is refused while off", async () => {
    const { ipc, pairing } = await fresh();
    const { deps } = makeDeps(pairing, {
      status: [{ address: "192.168.1.5", error: null }],
      addresses: [addr("192.168.1.5")],
      fingerprint: "AA",
    });
    await expect(ipc.remotePairingStart(deps)).rejects.toThrow();
  });

  it("pairing is refused when nothing is bound", async () => {
    const { ipc, config, pairing } = await fresh();
    config.setRemoteAccess({ enabled: true });
    const { deps } = makeDeps(pairing, {
      status: [{ address: "192.168.1.5", error: "EADDRINUSE" }],
      addresses: [addr("192.168.1.5")],
      fingerprint: "AA",
    });
    await expect(ipc.remotePairingStart(deps)).rejects.toThrow();
  });

  it("revoking drops the device's sockets", async () => {
    const { ipc, config, app, pairing } = await fresh();
    config.addDevice({
      id: "d1",
      name: "phone",
      tokenHash: "h",
      createdAt: 1,
      lastSeenAt: null,
      lastAddress: null,
      address: null,
      kind: "phone",
    });
    const { deps, remote } = makeDeps(pairing);
    const state = ipc.remoteDeviceRevoke(deps, "d1");
    expect(remote.dropDevice).toHaveBeenCalledWith("d1");
    expect(state.devices).toEqual([]);
    expect(app.loadConfig().remoteAccess.devices).toEqual([]);
  });

  it("the state names each listener's interface and counts skipped addresses", async () => {
    const { ipc, pairing } = await fresh();
    const { deps } = makeDeps(pairing, {
      status: [
        { address: "100.64.0.9", error: null },
        { address: "192.168.1.5", error: "EADDRINUSE" },
        { address: "192.168.9.9", error: null },
      ],
      addresses: [
        addr("100.64.0.9", { tailscale: true, iface: "tailscale0" }),
        addr("192.168.1.5", { iface: "enp8s0" }),
      ],
      skipped: 22,
    });
    const state = ipc.remoteAccessState(deps);
    expect(state.listening).toEqual([
      {
        address: "100.64.0.9",
        error: null,
        iface: "tailscale0",
        tailscale: true,
      },
      {
        address: "192.168.1.5",
        error: "EADDRINUSE",
        iface: "enp8s0",
        tailscale: false,
      },
      { address: "192.168.9.9", error: null, iface: null, tailscale: false },
    ]);
    expect(state.skipped).toBe(22);
  });

  it("the state carries the address each device paired through and last connected from", async () => {
    const { ipc, config, pairing } = await fresh();
    config.addDevice({
      id: "d1",
      name: "phone",
      tokenHash: "h",
      createdAt: 1,
      lastSeenAt: 2,
      lastAddress: "192.168.1.20",
      address: "192.168.1.5",
      kind: "phone",
    });
    const { deps } = makeDeps(pairing);
    expect(ipc.remoteAccessState(deps).devices[0]).toMatchObject({
      address: "192.168.1.5",
      lastSeenAt: 2,
      lastAddress: "192.168.1.20",
    });
  });

  it("the state never carries a token hash", async () => {
    const { ipc, config, pairing } = await fresh();
    config.addDevice({
      id: "d1",
      name: "phone",
      tokenHash: "secret-hash",
      createdAt: 1,
      lastSeenAt: null,
      lastAddress: null,
      address: null,
      kind: "phone",
    });
    const { deps } = makeDeps(pairing);
    expect(JSON.stringify(ipc.remoteAccessState(deps))).not.toContain(
      "secret-hash",
    );
  });

  it("shared IDs of missing workspaces are not saved, and apply runs after saving", async () => {
    const { ipc, app, pairing } = await fresh();
    const { deps, remote } = makeDeps(pairing, { workspaces: ["a", "b"] });
    remote.apply.mockImplementation(async () => {
      expect(app.loadConfig().remoteAccess.sharedWorkspaceIds).toEqual(["a"]);
    });
    const state = await ipc.remoteAccessSet(deps, {
      sharedWorkspaceIds: ["a", "ghost"],
    });
    expect(state.sharedWorkspaceIds).toEqual(["a"]);
    expect(remote.apply).toHaveBeenCalledOnce();
  });

  it("keeps the remote IDs of stored PCs and drops the unknown ones", async () => {
    const { ipc, app, pairing } = await fresh();
    const P = "3f2b8c1e-9a4d-4e6f-8b1a-2c3d4e5f6a7b";
    const Q = "00000000-0000-4000-8000-000000000000";
    app.updateConfig((c) => ({
      ...c,
      peers: {
        enabled: true,
        items: [
          {
            id: P,
            name: "pc",
            addresses: ["10.9.8.7"],
            port: 7777,
            fingerprint: "AA:BB:CC:DD",
            lastGoodAddress: null,
            token: { scheme: "plain", value: "t" },
            workspaces: [{ id: "ab12", name: "Movies" }],
            collections: [],
            lastConnectedAt: null,
            collapsed: false,
          },
        ],
      },
    }));
    const { deps } = makeDeps(pairing, { workspaces: ["a"] });
    const state = await ipc.remoteAccessSet(deps, {
      sharedWorkspaceIds: [
        "a",
        `remote:${P}:ab12`,
        `remote:${P}:cd34`,
        `remote:${Q}:ab12`,
        "remote:junk",
      ],
    });
    expect(state.sharedWorkspaceIds).toEqual(["a", `remote:${P}:ab12`]);
  });

  it("saves share all and keeps the checked list", async () => {
    const { ipc, pairing } = await fresh();
    const { deps } = makeDeps(pairing, { workspaces: ["a", "b"] });
    await ipc.remoteAccessSet(deps, { sharedWorkspaceIds: ["a"] });
    const state = await ipc.remoteAccessSet(deps, { shareAll: true });
    expect(state.shareAll).toBe(true);
    expect(state.sharedWorkspaceIds).toEqual(["a"]);
  });

  it("turning share all off returns to the list", async () => {
    const { ipc, pairing } = await fresh();
    const { deps } = makeDeps(pairing, { workspaces: ["a", "b"] });
    await ipc.remoteAccessSet(deps, { sharedWorkspaceIds: ["a"] });
    await ipc.remoteAccessSet(deps, { shareAll: true });
    const state = await ipc.remoteAccessSet(deps, { shareAll: false });
    expect(state.shareAll).toBe(false);
    expect(state.sharedWorkspaceIds).toEqual(["a"]);
  });

  it("the channel schema rejects ports outside 1024-65535", async () => {
    const { ChannelInputs } = await import("../../../shared/ipc/channels.js");
    const s = ChannelInputs.remote_access_set;
    expect(s.safeParse({ port: 1023 }).success).toBe(false);
    expect(s.safeParse({ port: 65536 }).success).toBe(false);
    expect(s.safeParse({ port: 1.5 }).success).toBe(false);
    expect(s.safeParse({ port: 47823 }).success).toBe(true);
  });

  it("remote_theme_report validates before the handler stores it", async () => {
    const { ipc, pairing } = await fresh();
    const { setRendererIndex } = await import("../../core/appUrl.js");
    const { REMOTE_THEME_TOKENS } =
      await import("../../../shared/remoteTheme.js");
    const { createRemoteThemeStore } = await import("../theme.js");
    const index = path.join(userData, "renderer", "index.html");
    setRendererIndex(index);
    const store = createRemoteThemeStore();
    ipc.registerRemoteAccessHandlers({
      ...(makeDeps(pairing).deps as object),
      remoteTheme: store,
    } as never);
    const report = (raw: unknown) =>
      ipcHandlers.get("remote_theme_report")!(
        { senderFrame: { url: pathToFileURL(index).href } },
        raw,
      );
    const vars = Object.fromEntries(
      REMOTE_THEME_TOKENS.map((t) => [t, "rgb(1, 2, 3)"]),
    );

    const both = {
      light: { appearance: "light", vars },
      dark: { appearance: "dark", vars },
      only: null,
    };
    await report(both);
    const stored = store.get();
    expect(stored).toEqual(both);
    await expect(
      report({
        ...both,
        dark: { appearance: "dark", vars: { ...vars, bg: "url(x)" } },
      }),
    ).rejects.toThrow(/Invalid IPC payload/);
    expect(store.get()).toBe(stored);
  });

  it("remote_playback_report validates before the handler stores it", async () => {
    const { ipc, pairing } = await fresh();
    const { setRendererIndex } = await import("../../core/appUrl.js");
    const index = path.join(userData, "renderer", "index.html");
    setRendererIndex(index);
    const remotePlayback = { report: vi.fn() };
    ipc.registerRemoteAccessHandlers({
      ...(makeDeps(pairing).deps as object),
      remotePlayback,
    } as never);
    const report = (raw: unknown) =>
      ipcHandlers.get("remote_playback_report")!(
        { senderFrame: { url: pathToFileURL(index).href } },
        raw,
      );
    const valid = {
      file: { workspaceId: "a", fileId: 1, kind: "video" },
      title: "clip.mp4",
      playing: true,
      position: 1,
      at: 5,
      rate: 1,
      duration: 10,
      canSeek: true,
      hasPrevious: false,
      hasNext: false,
      volume: 1,
      muted: false,
    };
    await report(valid);
    expect(remotePlayback.report).toHaveBeenCalledWith(valid);
    await expect(report({ ...valid, volume: 2 })).rejects.toThrow(
      /Invalid IPC payload/,
    );
    expect(remotePlayback.report).toHaveBeenCalledOnce();
  });

  it("set with playbackControl saves it", async () => {
    const { ipc, app, pairing } = await fresh();
    const { deps } = makeDeps(pairing);
    expect(ipc.remoteAccessState(deps).playbackControl).toBe(false);
    const state = await ipc.remoteAccessSet(deps, { playbackControl: true });
    expect(state.playbackControl).toBe(true);
    expect(app.loadConfig().remoteAccess.playbackControl).toBe(true);
  });

  describe("Tailscale certificate", () => {
    const tsAddresses = [
      addr("192.168.1.5"),
      addr("100.64.0.9", { tailscale: true, iface: "tailscale0" }),
      addr("fd7a:115c:a1e0::9", {
        family: 6,
        tailscale: true,
        iface: "tailscale0",
      }),
    ];
    const listening = tsAddresses.map((a) => ({
      address: a.address,
      error: null,
    }));
    const NAME = "arch-desk.taila770d4.ts.net";

    it("links use the name, first and trusted, while the certificate is in use", async () => {
      const { ipc, config, pairing } = await fresh();
      config.setRemoteAccess({
        enabled: true,
        port: 50000,
        tailscaleCert: true,
      });
      const { deps } = makeDeps(pairing, {
        status: listening,
        addresses: tsAddresses,
        fingerprint: "AA",
        tsName: NAME,
        tailscaleBound: true,
      });
      const open = await ipc.remoteOpenCodes(deps);
      expect(open.codes.map((c) => [c.address, c.url, c.trusted])).toEqual([
        [NAME, `https://${NAME}:50000/`, true],
        ["192.168.1.5", "https://192.168.1.5:50000/", false],
      ]);
      expect(open.codes[0].tailscale).toBe(true);
      const pair = await ipc.remotePairingStart(deps);
      expect(pair.codes[0].url).toMatch(
        new RegExp(`^https://${NAME.replace(/\./g, "\\.")}:50000/pair#`),
      );
      expect(pair.codes.map((c) => c.trusted)).toEqual([true, false]);
    });

    it("links keep the Tailscale IPs once the switch is off, before the drop ends", async () => {
      const { ipc, config, pairing } = await fresh();
      config.setRemoteAccess({
        enabled: true,
        port: 50000,
        tailscaleCert: false,
      });
      const { deps } = makeDeps(pairing, {
        status: listening,
        addresses: tsAddresses,
        fingerprint: "AA",
        tsName: NAME,
        tailscaleBound: true,
      });
      const open = await ipc.remoteOpenCodes(deps);
      expect(open.codes.map((c) => [c.url, c.trusted])).toEqual([
        ["https://192.168.1.5:50000/", false],
        ["https://100.64.0.9:50000/", false],
      ]);
    });

    it("links keep the Tailscale IPs while the certificate is not usable", async () => {
      const { ipc, config, pairing } = await fresh();
      config.setRemoteAccess({ enabled: true, port: 50000 });
      const { deps } = makeDeps(pairing, {
        status: listening,
        addresses: tsAddresses,
        fingerprint: "AA",
        tsName: null,
        tailscaleBound: true,
      });
      const open = await ipc.remoteOpenCodes(deps);
      expect(open.codes.map((c) => [c.url, c.trusted])).toEqual([
        ["https://192.168.1.5:50000/", false],
        ["https://100.64.0.9:50000/", false],
      ]);
    });

    it("links keep the addresses while no Tailscale listener is bound", async () => {
      const { ipc, config, pairing } = await fresh();
      config.setRemoteAccess({ enabled: true, port: 50000 });
      const { deps } = makeDeps(pairing, {
        status: [
          { address: "192.168.1.5", error: null },
          { address: "100.64.0.9", error: "EADDRNOTAVAIL" },
        ],
        addresses: tsAddresses.slice(0, 2),
        fingerprint: "AA",
        tsName: NAME,
        tailscaleBound: false,
      });
      const open = await ipc.remoteOpenCodes(deps);
      expect(open.codes.map((c) => c.url)).toEqual([
        "https://192.168.1.5:50000/",
      ]);
    });

    it("the state carries the switch and the status", async () => {
      const { ipc, config, pairing } = await fresh();
      config.setRemoteAccess({ enabled: true, tailscaleCert: true });
      const { deps, tsCert } = makeDeps(pairing, { tailscaleBound: true });
      const state = ipc.remoteAccessState(deps);
      expect(state.tailscaleCert).toBe(true);
      expect(tsCert.status).toHaveBeenCalledWith(true, true, true);
      expect(state.tailscale.reason).toBe("waiting");
    });

    it("set with tailscaleCert saves it, then applies", async () => {
      const { ipc, app, pairing } = await fresh();
      const { deps, remote } = makeDeps(pairing);
      remote.apply.mockImplementation(async () => {
        expect(app.loadConfig().remoteAccess.tailscaleCert).toBe(true);
      });
      const state = await ipc.remoteAccessSet(deps, { tailscaleCert: true });
      expect(state.tailscaleCert).toBe(true);
      expect(remote.apply).toHaveBeenCalledOnce();
    });

    it("check again refreshes while the switch and remote access are on", async () => {
      const { ipc, config, pairing } = await fresh();
      config.setRemoteAccess({ enabled: true, tailscaleCert: true });
      const { deps, tsCert } = makeDeps(pairing);
      let done = false;
      tsCert.refresh.mockImplementation(async () => {
        await Promise.resolve();
        done = true;
      });
      const state = await ipc.remoteTailscaleCheck(deps);
      expect(tsCert.refresh).toHaveBeenCalledOnce();
      // The state is read after the refresh settles.
      expect(done).toBe(true);
      expect(state.tailscaleCert).toBe(true);
    });

    it("check again runs nothing while either is off", async () => {
      const { ipc, config, pairing } = await fresh();
      const { deps, tsCert } = makeDeps(pairing);
      config.setRemoteAccess({ enabled: false, tailscaleCert: true });
      await ipc.remoteTailscaleCheck(deps);
      config.setRemoteAccess({ enabled: true, tailscaleCert: false });
      await ipc.remoteTailscaleCheck(deps);
      expect(tsCert.refresh).not.toHaveBeenCalled();
    });

    it("the channel schema accepts tailscaleCert", async () => {
      const { ChannelInputs } = await import("../../../shared/ipc/channels.js");
      const s = ChannelInputs.remote_access_set;
      expect(s.safeParse({ tailscaleCert: true }).success).toBe(true);
      expect(s.safeParse({ tailscaleCert: "yes" }).success).toBe(false);
    });
  });
});

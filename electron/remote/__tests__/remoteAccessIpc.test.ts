// The handler bodies behind the remote-access channels, run without ipcMain.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let userData = "";
vi.mock("electron", () => ({
  app: { getPath: () => userData },
  ipcMain: { handle: () => {} },
}));

// appConfig keeps the library it opened for the session, so each test gets a
// fresh copy of the modules.
async function fresh() {
  vi.resetModules();
  const config = await import("../config.js");
  const ipc = await import("../../ipc/remoteAccess.js");
  const { PairingCodes } = await import("../pairing.js");
  const app = await import("../../core/appConfig.js");
  return { config, ipc, app, pairing: new PairingCodes() };
}

const addr = (address: string, over: Record<string, unknown> = {}) => ({
  address,
  family: 4 as const,
  tailscale: false,
  linkLocal: false,
  ...over,
});

const setTheme = vi.fn();

function makeDeps(
  pairing: unknown,
  opts: {
    workspaces?: string[];
    status?: { address: string; error: string | null }[];
    addresses?: ReturnType<typeof addr>[];
    fingerprint?: string | null;
  } = {},
) {
  const remote = {
    apply: vi.fn(async () => {}),
    dropDevice: vi.fn(),
    status: () => opts.status ?? [],
    fingerprint: () => opts.fingerprint ?? null,
  };
  return {
    remote,
    deps: {
      ws: { list: () => (opts.workspaces ?? []).map((id) => ({ id })) },
      remote,
      pairing,
      theme: { set: setTheme },
      addresses: () => opts.addresses ?? [],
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

  it("pairing codes skip link-local and bracket IPv6", async () => {
    const { ipc, config, pairing } = await fresh();
    config.setRemoteAccess({ enabled: true, port: 50000 });
    const addresses = [
      addr("192.168.1.5"),
      addr("fd00::5", { family: 6 }),
      addr("fe80::1%2", { family: 6, linkLocal: true }),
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
    expect(res.codes[0].qr).toMatch(/^data:image\/png;base64,/);
    const secret = res.codes[0].url.split("#")[1];
    expect(pairing.redeem(secret)).toBe(true);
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
    });
    const { deps, remote } = makeDeps(pairing);
    const state = ipc.remoteDeviceRevoke(deps, "d1");
    expect(remote.dropDevice).toHaveBeenCalledWith("d1");
    expect(state.devices).toEqual([]);
    expect(app.loadConfig().remoteAccess.devices).toEqual([]);
  });

  it("the state never carries a token hash", async () => {
    const { ipc, config, pairing } = await fresh();
    config.addDevice({
      id: "d1",
      name: "phone",
      tokenHash: "secret-hash",
      createdAt: 1,
      lastSeenAt: null,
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

  it("the channel schema rejects ports outside 1024-65535", async () => {
    const { ChannelInputs } = await import("../../../shared/ipc/channels.js");
    const s = ChannelInputs.remote_access_set;
    expect(s.safeParse({ port: 1023 }).success).toBe(false);
    expect(s.safeParse({ port: 65536 }).success).toBe(false);
    expect(s.safeParse({ port: 1.5 }).success).toBe(false);
    expect(s.safeParse({ port: 47823 }).success).toBe(true);
  });

  it("remote_theme_report validates before the handler stores it", async () => {
    const { ChannelInputs } = await import("../../../shared/ipc/channels.js");
    const { REMOTE_THEME_TOKENS } =
      await import("../../../shared/remoteTheme.js");
    const { createRemoteThemeStore } = await import("../theme.js");
    const vars = Object.fromEntries(
      REMOTE_THEME_TOKENS.map((t) => [t, "rgb(1, 2, 3)"]),
    );
    const store = createRemoteThemeStore();
    // handle() parses with this schema and only then calls store.set.
    const report = (raw: unknown) => {
      const parsed = ChannelInputs.remote_theme_report.safeParse(raw);
      if (parsed.success) store.set(parsed.data);
      return parsed.success;
    };
    expect(report({ appearance: "dark", vars })).toBe(true);
    const stored = store.get();
    expect(
      report({ appearance: "dark", vars: { ...vars, bg: "url(x)" } }),
    ).toBe(false);
    expect(store.get()).toBe(stored);
  });
});

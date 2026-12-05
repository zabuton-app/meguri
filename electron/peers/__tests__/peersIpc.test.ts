// The peers channels as the renderer calls them, on stored settings and a
// real monitor and router; the host's client is faked, except where a test
// runs a host of its own.
import fs from "node:fs";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerRecord } from "../../core/appConfig.js";
import {
  parseRemoteWorkspaceId,
  remoteWorkspaceId,
} from "../../../shared/workspaceIds.js";
import type { PeerClient } from "../client.js";
import type { TokenCipher } from "../tokenCipher.js";
import { OTHER_LOOPBACKS } from "./loopback.js";

let userData = "";
const showSaveDialog = vi.hoisted(() => vi.fn());
const ipcHandlers = vi.hoisted(
  () => new Map<string, (event: unknown, raw: unknown) => unknown>(),
);
vi.mock("electron", () => ({
  app: { getPath: (n: string) => path.join(userData, n) },
  dialog: { showSaveDialog },
  ipcMain: {
    handle: (channel: string, fn: (event: unknown, raw: unknown) => unknown) =>
      ipcHandlers.set(channel, fn),
  },
}));

const P = "3f2b8c1e-9a4d-4e6f-8b1a-2c3d4e5f6a7b";
const Q = "00000000-0000-4000-8000-000000000000";
const COL = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const LOCAL = "0123456789abcdef";

function peer(over: Partial<PeerRecord> = {}): PeerRecord {
  return {
    id: P,
    name: "study-pc",
    addresses: ["10.9.8.7", "fd00::77"],
    port: 7777,
    fingerprint: "AA:BB:CC:DD",
    lastGoodAddress: "10.9.8.6",
    token: { scheme: "safe", value: "SEALED-TOKEN-VALUE" },
    workspaces: [
      { id: "ab12", name: "Movies", emoji: "x" },
      { id: "cd34", name: "Music" },
    ],
    collections: [
      { id: COL, name: "Favorites", emoji: "x", locked: false, count: 3 },
    ],
    lastConnectedAt: 1_700_000_000,
    collapsed: false,
    ...over,
  };
}

/** The part of Workspaces the handlers and router use, on a stored path. */
function fakeWs(active: string | null) {
  let activePath = active;
  return {
    get activeId() {
      return activePath;
    },
    activeRemote: () =>
      activePath ? parseRemoteWorkspaceId(activePath) : null,
    leaveRemote(peerId?: string) {
      const r = activePath ? parseRemoteWorkspaceId(activePath) : null;
      if (!r || (peerId !== undefined && r.peerId !== peerId)) return;
      activePath = LOCAL;
    },
  };
}

const cipher = (encrypted = true): TokenCipher => ({
  encrypted: () => encrypted,
  seal: (t) => ({ scheme: encrypted ? "safe" : "plain", value: t }),
  open: (t) => t.value,
});

async function setup(o: {
  enabled: boolean;
  items: PeerRecord[];
  active?: string | null;
  cipher?: TokenCipher;
  /** The app's own clients (peerClients) instead of the fake. */
  realClients?: boolean;
}) {
  vi.resetModules();
  ipcHandlers.clear();
  const app = await import("../../core/appConfig.js");
  const config = await import("../config.js");
  const { handle, installPeerRouter } =
    await import("../../core/ipcHandler.js");
  const { setRendererIndex } = await import("../../core/appUrl.js");
  const { createPeerRouter } = await import("../router.js");
  const { PeerMonitor } = await import("../monitor.js");
  const { registerPeerHandlers } = await import("../../ipc/peers.js");
  const { peerClients } = await import("../client.js");

  const index = path.join(userData, "renderer", "index.html");
  setRendererIndex(index);
  const fromApp = { senderFrame: { url: pathToFileURL(index).href } };
  const invoke = (channel: string, raw?: unknown) =>
    Promise.resolve(ipcHandlers.get(channel)!(fromApp, raw));

  app.updateConfig((c) => ({
    ...c,
    peers: { enabled: o.enabled, items: o.items },
  }));
  const peers = () => app.loadConfig().peers.items;
  const emit = vi.fn();
  const hellos = { count: 0 };
  const clientFor = vi.fn(
    () =>
      ({
        hello: async () => {
          hellos.count++;
          return { protocol: 2, address: "10.9.8.7" };
        },
        call: async () => ({
          workspaces: [
            { id: "ab12", label: "Movies" },
            { id: "cd34", label: "Music" },
          ],
        }),
      }) as unknown as PeerClient,
  );
  const theCipher = o.cipher ?? cipher();
  const real = peerClients(theCipher);
  const forget = vi.fn(real.forget);
  const monitor = new PeerMonitor({
    peers,
    enabled: () => app.loadConfig().peers.enabled,
    clientFor: o.realClients ? real.clientFor : clientFor,
    patch: config.patchPeer,
    onChange: () => emit("peers:changed", undefined),
    retryMs: 1000,
  });
  const ws = fakeWs(o.active ?? null);
  installPeerRouter(
    createPeerRouter({
      ws,
      monitor,
      peers,
      mediaBase: () => "http://127.0.0.1:1",
      isDevMode: () => false,
    }),
  );
  handle("app_status", () => ({ root: "local" }) as never);
  registerPeerHandlers({
    ws,
    mainWindow: () => null,
    emit,
    peers: {
      list: peers,
      enabled: () => app.loadConfig().peers.enabled,
      monitor,
      cipher: theCipher,
      forget,
    },
  } as never);
  return { app, invoke, emit, monitor, ws, hellos, forget, handle };
}

beforeEach(() => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-peers-ipc-"));
});

afterEach(() => {
  vi.useRealTimers();
  fs.rmSync(userData, { recursive: true, force: true });
});

describe("peers IPC", () => {
  it("lists the stored peers with remote IDs", async () => {
    const { invoke } = await setup({
      enabled: true,
      items: [
        peer(),
        peer({ id: Q, workspaces: [{ id: "ee55", name: "Photos" }] }),
      ],
    });
    const state = await invoke("peers_get");
    expect(state).toEqual({
      enabled: true,
      encrypted: true,
      thisName: os.hostname(),
      peers: [
        {
          id: P,
          name: "study-pc",
          status: "checking",
          lastConnectedAt: 1_700_000_000,
          collapsed: false,
          allId: remoteWorkspaceId(P, "__all__"),
          workspaces: [
            { id: remoteWorkspaceId(P, "ab12"), name: "Movies", emoji: "x" },
            { id: remoteWorkspaceId(P, "cd34"), name: "Music" },
          ],
          collections: [
            {
              id: remoteWorkspaceId(P, `collection:${COL}`),
              name: "Favorites",
              emoji: "x",
              locked: false,
              count: 3,
            },
          ],
        },
        {
          id: Q,
          name: "study-pc",
          status: "checking",
          lastConnectedAt: 1_700_000_000,
          collapsed: false,
          allId: null,
          workspaces: [{ id: remoteWorkspaceId(Q, "ee55"), name: "Photos" }],
          collections: [
            {
              id: remoteWorkspaceId(Q, `collection:${COL}`),
              name: "Favorites",
              emoji: "x",
              locked: false,
              count: 3,
            },
          ],
        },
      ],
    });
  });

  it("peers_get never contains a token, an address or a fingerprint", async () => {
    const { invoke } = await setup({ enabled: true, items: [peer()] });
    const json = JSON.stringify(await invoke("peers_get"));
    for (const secret of [
      "SEALED-TOKEN-VALUE",
      "10.9.8.7",
      "10.9.8.6",
      "fd00::77",
      "AA:BB:CC:DD",
      "7777",
    ]) {
      expect(json).not.toContain(secret);
    }
  });

  it("is not encrypted when the cipher cannot, or a token is stored plain", async () => {
    const off = await setup({
      enabled: false,
      items: [peer()],
      cipher: cipher(false),
    });
    expect(await off.invoke("peers_get")).toMatchObject({ encrypted: false });
    const plain = await setup({
      enabled: false,
      items: [peer({ token: { scheme: "plain", value: "t" } })],
    });
    expect(await plain.invoke("peers_get")).toMatchObject({
      encrypted: false,
    });
  });

  it("removing the active peer moves to a local workspace", async () => {
    const active = remoteWorkspaceId(P, "ab12");
    const { invoke, emit, app, forget } = await setup({
      enabled: true,
      items: [peer()],
      active,
    });
    expect(await invoke("app_status")).toMatchObject({
      workspaceId: active,
      remote: { host: "study-pc", workspace: "Movies" },
    });
    const state = await invoke("peer_remove", { id: P });
    expect(state).toMatchObject({ peers: [] });
    expect(app.loadConfig().peers.items).toEqual([]);
    expect(forget).toHaveBeenCalledWith(P);
    expect(emit).toHaveBeenCalledWith("workspace:changed", {
      activeId: LOCAL,
    });
    expect(emit).toHaveBeenCalledWith("peers:changed", undefined);
    // app_status then answers the local one.
    expect(await invoke("app_status")).toEqual({ root: "local" });
  });

  it("removing a peer drops its IDs from the phone share set", async () => {
    const { invoke, app } = await setup({
      enabled: true,
      items: [peer(), peer({ id: Q })],
    });
    const mine = [remoteWorkspaceId(P, "ab12"), remoteWorkspaceId(P, "cd34")];
    const other = remoteWorkspaceId(Q, "ab12");
    app.updateConfig((c) => ({
      ...c,
      remoteAccess: {
        ...c.remoteAccess,
        sharedWorkspaceIds: [LOCAL, ...mine, other],
      },
    }));
    await invoke("peer_remove", { id: P });
    expect(app.loadConfig().remoteAccess.sharedWorkspaceIds).toEqual([
      LOCAL,
      other,
    ]);
  });

  it("removing another peer keeps the active workspace", async () => {
    const active = remoteWorkspaceId(P, "ab12");
    const { invoke, emit, ws } = await setup({
      enabled: true,
      items: [peer(), peer({ id: Q })],
      active,
    });
    await invoke("peer_remove", { id: Q });
    expect(ws.activeId).toBe(active);
    expect(emit).not.toHaveBeenCalledWith(
      "workspace:changed",
      expect.anything(),
    );
  });

  it("turning the switch off leaves the stored peers and stops checks", async () => {
    vi.useFakeTimers();
    const active = remoteWorkspaceId(P, "ab12");
    const { invoke, emit, app, hellos, ws } = await setup({
      enabled: false,
      items: [peer()],
      active,
    });
    // On: the monitor checks at once.
    await invoke("peers_set_enabled", { enabled: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(hellos.count).toBe(1);
    expect(emit).toHaveBeenCalledWith("peers:changed", undefined);

    // An offline peer would be retried; off, nothing is.
    const state = await invoke("peers_set_enabled", { enabled: false });
    expect(state).toMatchObject({ enabled: false, peers: [{ id: P }] });
    expect(app.loadConfig().peers.items).toHaveLength(1);
    expect(ws.activeId).toBe(LOCAL);
    expect(emit).toHaveBeenCalledWith("workspace:changed", {
      activeId: LOCAL,
    });
    await vi.advanceTimersByTimeAsync(5000);
    expect(hellos.count).toBe(1);
  });

  it("peer_add with the switch off is refused", async () => {
    const { invoke } = await setup({ enabled: false, items: [] });
    await expect(
      invoke("peer_add", { code: "anything", thisName: "desk" }),
    ).rejects.toThrow("Connecting to other PCs is off");
  });

  it("peer_rename trims, and refuses an empty or long name", async () => {
    const { invoke, emit } = await setup({ enabled: false, items: [peer()] });
    expect(
      await invoke("peer_rename", { id: P, name: "  Living room  " }),
    ).toMatchObject({ peers: [{ name: "Living room" }] });
    expect(emit).toHaveBeenCalledWith("peers:changed", undefined);
    await expect(
      invoke("peer_rename", { id: P, name: "   " }),
    ).rejects.toThrow();
    await expect(
      invoke("peer_rename", { id: P, name: "x".repeat(65) }),
    ).rejects.toThrow();
  });

  it("peer_set_collapsed stores the flag", async () => {
    const { invoke, app } = await setup({ enabled: false, items: [peer()] });
    expect(
      await invoke("peer_set_collapsed", { id: P, collapsed: true }),
    ).toMatchObject({ peers: [{ collapsed: true }] });
    expect(app.loadConfig().peers.items[0].collapsed).toBe(true);
  });

  it("peer_check answers with the status after the check", async () => {
    const { invoke } = await setup({ enabled: true, items: [peer()] });
    expect(await invoke("peer_check", { id: P })).toMatchObject({
      peers: [{ status: "online" }],
    });
  });

  it("peer_code_inspect reads a code without storing anything", async () => {
    const { invoke, app } = await setup({ enabled: true, items: [] });
    expect(await invoke("peer_code_inspect", { code: "nonsense" })).toEqual({
      ok: false,
      reason: "format",
    });
    expect(app.loadConfig().peers.items).toEqual([]);
  });

  it.runIf(OTHER_LOOPBACKS)(
    "after a call succeeds on the second address, the next call tries that address first",
    async () => {
      const { loadOrCreateCert } = await import("../../remote/cert.js");
      const cert = await loadOrCreateCert(path.join(userData, "cert"));
      const host = https.createServer(
        { key: cert.key, cert: cert.cert },
        (_req, res) => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ items: [], nextCursor: null }));
        },
      );
      await new Promise<void>((r) => host.listen(0, "127.0.0.1", r));
      const port = (host.address() as net.AddressInfo).port;
      // An address that accepts and drops at once: counted, and quick to fail.
      let dead = 0;
      const deadServer = net.createServer((s) => {
        dead++;
        s.destroy();
      });
      await new Promise<void>((r) => deadServer.listen(port, "127.0.0.2", r));
      try {
        const { invoke, handle } = await setup({
          enabled: true,
          realClients: true,
          active: remoteWorkspaceId(P, "ab12"),
          items: [
            peer({
              addresses: ["127.0.0.2", "127.0.0.1"],
              port,
              fingerprint: cert.fingerprint,
              lastGoodAddress: "127.0.0.2",
              token: { scheme: "plain", value: "t" },
            }),
          ],
        });
        handle("files_search", () => {
          throw new Error("ran locally");
        });
        const search = () => invoke("files_search", { query: {} });
        await expect(search()).resolves.toEqual({
          items: [],
          nextCursor: null,
        });
        expect(dead).toBe(1);
        await search();
        await search();
        expect(dead).toBe(1);
      } finally {
        host.closeAllConnections();
        await new Promise((r) => host.close(r));
        await new Promise((r) => deadServer.close(r));
      }
    },
  );

  describe("peer_file_download", () => {
    const ID = remoteWorkspaceId(P, "ab12");
    let requests: string[] = [];
    let host: https.Server;
    let hostPeer: PeerRecord;
    let behavior: (res: import("node:http").ServerResponse) => void;

    beforeEach(async () => {
      requests = [];
      showSaveDialog.mockReset();
      behavior = (res) => {
        res.writeHead(200, { "Content-Length": "5" });
        res.end("hello");
      };
      const { loadOrCreateCert } = await import("../../remote/cert.js");
      const cert = await loadOrCreateCert(path.join(userData, "cert"));
      host = https.createServer(
        { key: cert.key, cert: cert.cert },
        (req, res) => {
          requests.push(req.url ?? "");
          behavior(res);
        },
      );
      await new Promise<void>((r) => host.listen(0, "127.0.0.1", r));
      hostPeer = peer({
        addresses: ["127.0.0.1"],
        port: (host.address() as net.AddressInfo).port,
        fingerprint: cert.fingerprint,
        lastGoodAddress: null,
        token: { scheme: "plain", value: "t" },
      });
    });
    afterEach(async () => {
      host.closeAllConnections();
      await new Promise((r) => host.close(r));
    });

    const start = () =>
      setup({ enabled: true, realClients: true, items: [hostPeer] });
    const input = { workspaceId: ID, fileId: 7, name: "clip.mp4" };

    it("saves the host's bytes to the chosen path", async () => {
      const { invoke } = await start();
      const dest = path.join(userData, "out.mp4");
      showSaveDialog.mockResolvedValue({ canceled: false, filePath: dest });
      await expect(invoke("peer_file_download", input)).resolves.toEqual({
        saved: true,
      });
      expect(fs.readFileSync(dest, "utf8")).toBe("hello");
      expect(requests).toEqual(["/ws/ab12/download/7"]);
      expect(
        fs.readdirSync(userData).filter((f) => f.endsWith(".part")),
      ).toEqual([]);
    });

    it("writes nothing when the dialog is cancelled", async () => {
      const { invoke } = await start();
      showSaveDialog.mockResolvedValue({ canceled: true });
      await expect(invoke("peer_file_download", input)).resolves.toEqual({
        saved: false,
      });
      expect(requests).toEqual([]);
    });

    it("a 401 leaves no file and reports unauthorized", async () => {
      const { invoke, monitor } = await start();
      const report = vi.spyOn(monitor, "report");
      behavior = (res) => res.writeHead(401).end();
      const dest = path.join(userData, "out.mp4");
      showSaveDialog.mockResolvedValue({ canceled: false, filePath: dest });
      await expect(invoke("peer_file_download", input)).rejects.toThrow();
      expect(report).toHaveBeenCalledWith(P, "unauthorized");
      expect(fs.existsSync(dest)).toBe(false);
      expect(
        fs.readdirSync(userData).filter((f) => f.endsWith(".part")),
      ).toEqual([]);
    });

    it("a dropped stream leaves no partial file", async () => {
      const { invoke } = await start();
      behavior = (res) => {
        res.writeHead(200, { "Content-Length": "100" });
        res.write("part", () => res.socket?.destroy());
      };
      const dest = path.join(userData, "out.mp4");
      showSaveDialog.mockResolvedValue({ canceled: false, filePath: dest });
      await expect(invoke("peer_file_download", input)).rejects.toThrow();
      expect(fs.existsSync(dest)).toBe(false);
      expect(
        fs.readdirSync(userData).filter((f) => f.endsWith(".part")),
      ).toEqual([]);
    });

    it("throws without a request for a local or malformed workspaceId", async () => {
      const { invoke } = await start();
      for (const workspaceId of [
        LOCAL,
        "remote:nonsense",
        remoteWorkspaceId(Q, "ab12"),
        remoteWorkspaceId(P, "__all__"),
        remoteWorkspaceId(P, "../x"),
      ]) {
        await expect(
          invoke("peer_file_download", { ...input, workspaceId }),
        ).rejects.toThrow();
      }
      expect(showSaveDialog).not.toHaveBeenCalled();
      expect(requests).toEqual([]);
    });

    it("rejects a fileId that is not a positive integer", async () => {
      const { invoke } = await start();
      for (const fileId of [0, -1, 1.5]) {
        await expect(
          invoke("peer_file_download", { ...input, fileId }),
        ).rejects.toThrow();
      }
      expect(showSaveDialog).not.toHaveBeenCalled();
    });

    it("reduces a name with a separator to its base name in Downloads", async () => {
      const { invoke } = await start();
      showSaveDialog.mockResolvedValue({ canceled: true });
      await invoke("peer_file_download", { ...input, name: "../x.mp4" });
      expect(
        (showSaveDialog.mock.calls[0][1] as { defaultPath: string })
          .defaultPath,
      ).toBe(path.join(userData, "downloads", "x.mp4"));
    });
  });
});

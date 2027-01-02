import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { PositionWriter } from "../../core/positionWriter.js";
import { encodePeerCode } from "../../../shared/peerCode.js";
import type { RemoteAccessConfig } from "../../core/appConfig.js";
import { loadOrCreateCert, type HostCert } from "../../remote/cert.js";
import type { RemoteDeps } from "../../remote/channels.js";
import { PairingCodes } from "../../remote/pairing.js";
import type { ListenAddress } from "../../remote/ranges.js";
import { RemoteServer } from "../../remote/server.js";
import type { PeerClient } from "../client.js";
import type { TokenCipher } from "../tokenCipher.js";
import { OTHER_LOOPBACKS } from "./loopback.js";

vi.mock("../../core/logger.js", () => {
  const log = { error: vi.fn(), warn: vi.fn(), info: vi.fn() };
  return { scopedLog: () => log, default: log };
});

let userData = "";
vi.mock("electron", () => ({ app: { getPath: () => userData } }));

const cipher: TokenCipher = {
  encrypted: () => false,
  seal: (token) => ({ scheme: "plain", value: token }),
  open: (t) => t.value,
};

const OTHER_FINGERPRINT = Array.from({ length: 32 }, () => "AB").join(":");
const LOCAL: ListenAddress = {
  address: "127.0.0.1",
  family: 4,
  tailscale: false,
  iface: "lo",
};

let hostCert: HostCert;
let certDir: string;
let cfg: RemoteAccessConfig;
let remote: RemoteServer | null = null;
let peerPairing: PairingCodes;

beforeAll(async () => {
  certDir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-pairpeer-cert-"));
  hostCert = await loadOrCreateCert(certDir);
});

afterAll(() => {
  fs.rmSync(certDir, { recursive: true, force: true });
});

beforeEach(() => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-pairpeer-"));
});

afterEach(async () => {
  await remote?.stop();
  remote = null;
  fs.rmSync(userData, { recursive: true, force: true });
});

async function freePort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const { port } = s.address() as net.AddressInfo;
  await new Promise((r) => s.close(r));
  return port;
}

async function startHost(
  shared: string[] = ["a1"],
  list?: RemoteDeps["ws"]["list"],
) {
  cfg = {
    enabled: true,
    tailscaleCert: false,
    playbackControl: false,
    port: await freePort(),
    shareAll: false,
    sharedWorkspaceIds: shared,
    devices: [],
  };
  peerPairing = new PairingCodes();
  const deps: RemoteDeps = {
    ws: {
      byId: () => null,
      list:
        list ??
        (() => [
          { id: "a1", path: "/videos", label: "Videos", active: true },
          { id: "b2", path: "/music", label: "Music", active: false },
        ]),
    },
    queryClient: { run: vi.fn() as never },
    theme: () => null,
    css: () => null,
    home: () => ({
      show: true,
      startOnHome: false,
      resumePlayback: true,
      unreadable: [],
      layout: null,
      collections: [],
    }),
    logo: () => "data:image/png;base64,AAA",
    isScanning: () => false,
    collections: () => [],
    peers: { shared: () => [], forward: vi.fn() },
    edits: { setWatchLater: vi.fn(), played: vi.fn(), metaChanged: vi.fn() },
    positions: new PositionWriter(() => {}),
    hostName: () => "host",
    playback: { allowed: () => false, state: () => null, command: () => null },
  };
  remote = new RemoteServer({
    cert: async () => hostCert,
    config: () => cfg,
    deps,
    mediaBase: () => null,
    mediaToken: () => "media-token",
    pairing: new PairingCodes(),
    peerPairing,
    helloAddresses: () => ["192.0.2.7", "fe80::1%eth0"],
    addDevice: (d) => {
      cfg = { ...cfg, devices: [...cfg.devices, d] };
    },
    touchDevice: () => {},
    addresses: () => [LOCAL],
    isAllowed: () => true,
  });
  await remote.apply();
}

function code(over: Partial<Parameters<typeof encodePeerCode>[0]> = {}) {
  const { secret, expiresAt } = peerPairing.start();
  return encodePeerCode({
    v: 1,
    name: "Desk",
    addresses: ["127.0.0.1"],
    port: cfg.port,
    secret,
    fingerprint: hostCert.fingerprint,
    expiresAt,
    ...over,
  });
}

async function modules() {
  vi.resetModules();
  const pair = await import("../pairPeer.js");
  const app = await import("../../core/appConfig.js");
  return {
    ...pair,
    loadConfig: app.loadConfig,
    MAX_PEER_ENTRIES: app.MAX_PEER_ENTRIES,
  };
}

describe("addPeer", () => {
  it("adds a peer whose workspaces are the shared ones, without __all__", async () => {
    await startHost(["a1", "b2"]);
    const { addPeer, loadConfig } = await modules();
    const r = await addPeer({
      text: code(),
      thisName: "Laptop",
      cipher,
      now: Date.now(),
    });
    expect(r.ok).toBe(true);
    const [p] = loadConfig().peers.items;
    expect(p).toMatchObject({
      name: "Desk",
      addresses: ["192.0.2.7"],
      port: cfg.port,
      fingerprint: hostCert.fingerprint,
      lastGoodAddress: "127.0.0.1",
      collapsed: false,
    });
    expect(p.token.value).toBeTruthy();
    expect(p.workspaces.map((w) => [w.id, w.name])).toEqual([
      ["a1", "Videos"],
      ["b2", "Music"],
    ]);
    expect(p.lastConnectedAt).toBeGreaterThan(1_000_000_000);
    expect(p.lastConnectedAt).toBeLessThan(10_000_000_000);
  });

  it("keeps one peer and its id when a second code of the same host is pasted", async () => {
    await startHost();
    const { addPeer, loadConfig } = await modules();
    const first = await addPeer({
      text: code(),
      thisName: "Laptop",
      cipher,
      now: Date.now(),
    });
    const second = await addPeer({
      text: code(),
      thisName: "Laptop",
      cipher,
      now: Date.now(),
    });
    expect(first.ok && second.ok).toBe(true);
    expect(loadConfig().peers.items).toHaveLength(1);
    expect(second).toEqual(first);
  });

  it("replaceId takes the new fingerprint and keeps id, name and collapsed", async () => {
    await startHost();
    const { addPeer, loadConfig } = await modules();
    const { upsertPeer } = await import("../config.js");
    upsertPeer({
      id: "old",
      name: "My desk",
      addresses: ["10.0.0.1"],
      port: 1111,
      fingerprint: OTHER_FINGERPRINT,
      lastGoodAddress: null,
      token: { scheme: "plain", value: "stale" },
      workspaces: [],
      collections: [],
      lastConnectedAt: null,
      collapsed: true,
    });
    const r = await addPeer({
      text: code(),
      thisName: "Laptop",
      replaceId: "old",
      cipher,
      now: Date.now(),
    });
    expect(r).toEqual({ ok: true, peerId: "old" });
    const items = loadConfig().peers.items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: "old",
      name: "My desk",
      collapsed: true,
      fingerprint: hostCert.fingerprint,
      port: cfg.port,
    });
    expect(items[0].token.value).not.toBe("stale");
  });

  it("fails an expired code without a network call", async () => {
    await startHost();
    const { addPeer, inspectPeerCode } = await modules();
    const text = code({ expiresAt: 1000 });
    expect(inspectPeerCode(text, 1000)).toEqual({
      ok: false,
      reason: "expired",
    });
    await remote?.stop();
    expect(await addPeer({ text, thisName: "L", cipher, now: 2000 })).toEqual({
      ok: false,
      reason: "expired",
    });
  });

  it.runIf(OTHER_LOOPBACKS)(
    "reports unreachable with every address tried",
    async () => {
      await startHost();
      const dead = await freePort();
      const { addPeer } = await modules();
      const r = await addPeer({
        text: code({ addresses: ["127.0.0.1", "127.0.0.2"], port: dead }),
        thisName: "L",
        cipher,
        now: Date.now(),
      });
      expect(r).toEqual({
        ok: false,
        reason: "unreachable",
        tried: ["127.0.0.1", "127.0.0.2"],
      });
    },
  );

  it("rejects a used code, and a different certificate", async () => {
    await startHost();
    const { addPeer } = await modules();
    const text = code();
    expect(
      (await addPeer({ text, thisName: "L", cipher, now: Date.now() })).ok,
    ).toBe(true);
    expect(
      await addPeer({ text, thisName: "L", cipher, now: Date.now() }),
    ).toEqual({
      ok: false,
      reason: "rejected",
    });
    expect(
      await addPeer({
        text: code({ fingerprint: OTHER_FINGERPRINT }),
        thisName: "L",
        cipher,
        now: Date.now(),
      }),
    ).toEqual({ ok: false, reason: "rejected" });
  });

  it("keeps the pairing when the host's details cannot be read after it", async () => {
    await startHost(["a1"], () => {
      throw new Error("db closed");
    });
    const { addPeer, loadConfig } = await modules();
    const r = await addPeer({
      text: code({ addresses: ["127.0.0.1", "not-an-ip"] }),
      thisName: "Laptop",
      cipher,
      now: Date.now(),
    });
    expect(r.ok).toBe(true);
    expect(cfg.devices).toHaveLength(1);
    const [p] = loadConfig().peers.items;
    expect(p).toMatchObject({
      name: "Desk",
      addresses: ["127.0.0.1"],
      port: cfg.port,
      fingerprint: hostCert.fingerprint,
      lastGoodAddress: "127.0.0.1",
      workspaces: [],
    });
    expect(p.token.value).toBeTruthy();
  });

  it("reports format errors", async () => {
    const { addPeer, inspectPeerCode } = await modules();
    expect(inspectPeerCode("nope", 0)).toEqual({ ok: false, reason: "format" });
    expect(
      await addPeer({ text: "nope", thisName: "L", cipher, now: 0 }),
    ).toEqual({ ok: false, reason: "format" });
  });
});

describe("inspectPeerCode", () => {
  it("summarises a valid code and finds a known peer", async () => {
    await startHost();
    const { addPeer, inspectPeerCode } = await modules();
    const text = code({ addresses: ["127.0.0.1", "10.0.0.2"] });
    expect(inspectPeerCode(text, Date.now())).toMatchObject({
      ok: true,
      name: "Desk",
      addressCount: 2,
      knownPeerId: null,
    });
    const r = await addPeer({ text, thisName: "L", cipher, now: Date.now() });
    expect(inspectPeerCode(code(), Date.now())).toMatchObject({
      knownPeerId: r.ok ? r.peerId : "x",
    });
  });
});

describe("readHost", () => {
  it("keeps only what this PC can use of what the host says", async () => {
    const { readHost } = await modules();
    const many = Array.from({ length: 20 }, (_, i) => `10.0.0.${i + 1}`);
    const client = {
      hello: async () => ({
        protocol: 2,
        address: "127.0.0.1",
        port: 70000,
        addresses: ["evil.example", "fe80::1%eth0", ...many],
      }),
      call: async () => ({
        workspaces: [
          { id: "__all__", label: "All" },
          { id: "../x", label: "Bad" },
          { id: "c3", label: "n".repeat(300), emoji: "e".repeat(17) },
          { id: "d4", label: "Music", emoji: "🎵" },
        ],
      }),
    } as unknown as PeerClient;
    expect(await readHost(client)).toEqual({
      address: "127.0.0.1",
      port: undefined,
      addresses: many.slice(0, 16),
      workspaces: [
        { id: "c3", name: "n".repeat(200) },
        { id: "d4", name: "Music", emoji: "🎵" },
      ],
      collections: [],
    });
  });

  it("keeps a host's collections without their items", async () => {
    const { readHost } = await modules();
    const id = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
    const item = { workspaceId: "d4", fileId: 1, addedAt: 0 };
    const client = {
      hello: async () => ({ protocol: 2, address: "127.0.0.1" }),
      call: async () => ({
        workspaces: [],
        collections: [
          {
            id: "watch-later",
            name: "Watch Later",
            active: false,
            items: [],
            createdAt: 0,
            updatedAt: 0,
            locked: true,
          },
          {
            id,
            name: "Favorites",
            emoji: "⭐",
            active: false,
            items: [item, item],
            createdAt: 0,
            updatedAt: 0,
            locked: false,
          },
          {
            id: "../x",
            name: "Bad",
            active: false,
            items: [item],
            createdAt: 0,
            updatedAt: 0,
            locked: false,
          },
        ],
      }),
    } as unknown as PeerClient;
    expect((await readHost(client)).collections).toEqual([
      { id: "watch-later", name: "Watch Later", locked: true, count: 0 },
      { id, name: "Favorites", emoji: "⭐", locked: false, count: 2 },
    ]);
  });
  it("keeps the first of each ID, and no more than MAX_PEER_ENTRIES", async () => {
    const { readHost, MAX_PEER_ENTRIES } = await modules();
    const ws = (i: number) => ({ id: i.toString(16), label: `w${i}` });
    const col = (i: number) => ({
      id: `00000000-0000-4000-8000-${i.toString(16).padStart(12, "0")}`,
      name: `c${i}`,
      locked: false,
      items: [],
    });
    const many = MAX_PEER_ENTRIES + 50;
    const client = {
      hello: async () => ({ protocol: 2, address: "127.0.0.1" }),
      call: async () => ({
        workspaces: [
          { id: "1", label: "First" },
          { id: "1", label: "Again" },
          ...Array.from({ length: many }, (_, i) => ws(i + 2)),
          // Past the cap, so never read.
          ...Array.from({ length: 1000 }, () => ({})),
        ],
        collections: [
          col(1),
          { ...col(1), name: "Again" },
          ...Array.from({ length: many }, (_, i) => col(i + 2)),
          ...Array.from({ length: 1000 }, () => ({})),
        ],
      }),
    } as unknown as PeerClient;
    const host = await readHost(client);
    expect(host.workspaces).toHaveLength(MAX_PEER_ENTRIES - 1);
    expect(host.workspaces[0]).toEqual({ id: "1", name: "First" });
    expect(new Set(host.workspaces.map((w) => w.id)).size).toBe(
      host.workspaces.length,
    );
    expect(host.collections).toHaveLength(MAX_PEER_ENTRIES - 1);
    expect(host.collections[0].name).toBe("c1");
    expect(new Set(host.collections.map((c) => c.id)).size).toBe(
      host.collections.length,
    );
  });
});

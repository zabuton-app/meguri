import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writeStoredSettings } from "../../core/__tests__/storedSettings.js";

let userData = "";
vi.mock("electron", () => ({ app: { getPath: () => userData } }));

// appConfig keeps the library it opened for the session, so each test gets a
// fresh copy of the modules.
async function fresh() {
  vi.resetModules();
  const app = await import("../../core/appConfig.js");
  const peers = await import("../config.js");
  return { app, peers };
}

const peer = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: `pc ${id}`,
  addresses: ["100.64.0.1"],
  port: 47823,
  fingerprint: `fp-${id}`,
  lastGoodAddress: null,
  token: { scheme: "plain" as const, value: `tok-${id}` },
  workspaces: [{ id: "a1", name: "Videos", emoji: "🎬" }],
  collections: [],
  lastConnectedAt: null,
  collapsed: false,
  ...over,
});

beforeEach(() => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-peers-config-"));
});

afterEach(() => {
  fs.rmSync(userData, { recursive: true, force: true });
});

describe("the peers settings", () => {
  it("defaults to off with no peers", async () => {
    const { app } = await fresh();
    expect(app.loadConfig().peers).toEqual({ enabled: false, items: [] });
  });

  it("drops an entry without a fingerprint and keeps the rest", async () => {
    const broken: Record<string, unknown> = peer("bad");
    delete broken.fingerprint;
    writeStoredSettings(userData, {
      peers: { enabled: true, items: [peer("a"), broken, peer("b")] },
    });
    const { app } = await fresh();
    const p = app.loadConfig().peers;
    expect(p.enabled).toBe(true);
    expect(p.items.map((i) => i.id)).toEqual(["a", "b"]);
  });

  it("drops a record a host or a hand edit left unusable", async () => {
    writeStoredSettings(userData, {
      peers: {
        enabled: true,
        items: [
          peer("fp", { fingerprint: "" }),
          peer("tok", { token: { scheme: "plain", value: "" } }),
          peer("low", { port: 80 }),
          peer("high", { port: 70000 }),
          peer("ok"),
        ],
      },
    });
    const { app } = await fresh();
    expect(app.loadConfig().peers.items.map((i) => i.id)).toEqual(["ok"]);
  });

  it("keeps only addresses and workspaces this PC can use", async () => {
    const many = Array.from({ length: 20 }, (_, i) => `10.0.0.${i + 1}`);
    writeStoredSettings(userData, {
      peers: {
        enabled: true,
        items: [
          peer("a", {
            addresses: ["evil.example", "fe80::1%eth0", "::1", ...many],
            lastGoodAddress: "evil.example",
            workspaces: [
              { id: "../x", name: "Bad" },
              { id: "A1", name: "Upper" },
              { id: "0123456789abcdef0123456789abcdef0", name: "Long" },
              { id: "b2", name: "n".repeat(300), emoji: "e".repeat(17) },
              { id: "c3", name: "Music", emoji: "🎵" },
            ],
          }),
        ],
      },
    });
    const { app } = await fresh();
    const [p] = app.loadConfig().peers.items;
    expect(p.addresses).toEqual(["::1", ...many.slice(0, 15)]);
    expect(p.lastGoodAddress).toBeNull();
    expect(p.workspaces).toEqual([
      { id: "b2", name: "n".repeat(200) },
      { id: "c3", name: "Music", emoji: "🎵" },
    ]);
  });

  it("keeps the first of each workspace and collection ID, up to MAX_PEER_ENTRIES", async () => {
    const col = (i: number) => ({
      id: `00000000-0000-4000-8000-${i.toString(16).padStart(12, "0")}`,
      name: `c${i}`,
      locked: false,
      count: 0,
    });
    const many = 300;
    writeStoredSettings(userData, {
      peers: {
        enabled: true,
        items: [
          peer("a", {
            workspaces: [
              { id: "a1", name: "First" },
              { id: "a1", name: "Again" },
              ...Array.from({ length: many }, (_, i) => ({
                id: (i + 0x100).toString(16),
                name: `w${i}`,
              })),
            ],
            collections: [
              col(1),
              { ...col(1), name: "Again" },
              ...Array.from({ length: many }, (_, i) => col(i + 2)),
            ],
          }),
        ],
      },
    });
    const { app } = await fresh();
    const [p] = app.loadConfig().peers.items;
    expect(p.workspaces).toHaveLength(app.MAX_PEER_ENTRIES);
    expect(p.workspaces[0]).toEqual({ id: "a1", name: "First" });
    expect(p.workspaces[1].id).toBe("100");
    expect(p.collections).toHaveLength(app.MAX_PEER_ENTRIES);
    expect(p.collections[0].name).toBe("c1");
    expect(p.collections[1].name).toBe("c2");
  });

  it("loads a record stored before collections existed with none", async () => {
    const old: Record<string, unknown> = { ...peer("a") };
    delete old.collections;
    writeStoredSettings(userData, {
      peers: { enabled: true, items: [old] },
    });
    const { app } = await fresh();
    expect(app.loadConfig().peers.items[0].collections).toEqual([]);
  });

  it("keeps only collections with a usable ID", async () => {
    const id = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
    writeStoredSettings(userData, {
      peers: {
        enabled: true,
        items: [
          peer("a", {
            collections: [
              { id: "../x", name: "Bad", locked: false, count: 1 },
              { id: id.toUpperCase(), name: "Upper", locked: false, count: 1 },
              {
                id: "watch-later",
                name: "Watch Later",
                locked: true,
                count: 0,
              },
              {
                id,
                name: "n".repeat(300),
                emoji: "e".repeat(17),
                locked: false,
                count: 2,
              },
            ],
          }),
        ],
      },
    });
    const { app } = await fresh();
    expect(app.loadConfig().peers.items[0].collections).toEqual([
      { id: "watch-later", name: "Watch Later", locked: true, count: 0 },
      { id, name: "n".repeat(200), locked: false, count: 2 },
    ]);
  });

  it("upserts by id and removes", async () => {
    const { app, peers } = await fresh();
    peers.upsertPeer(peer("a"));
    peers.upsertPeer(peer("b"));
    peers.upsertPeer(peer("a", { name: "renamed" }));
    expect(app.loadConfig().peers.items.map((i) => i.name)).toEqual([
      "renamed",
      "pc b",
    ]);
    expect(peers.removePeer("a")).toBe(true);
    expect(peers.removePeer("a")).toBe(false);
    expect(app.loadConfig().peers.items.map((i) => i.id)).toEqual(["b"]);
  });

  it("patchPeer leaves other peers and other config keys untouched", async () => {
    const { app, peers } = await fresh();
    app.updateConfig((c) => ({ ...c, noteTemplate: "keep me" }));
    peers.upsertPeer(peer("a"));
    peers.upsertPeer(peer("b"));
    peers.patchPeer("a", { collapsed: true, lastConnectedAt: 5 });
    const c = app.loadConfig();
    expect(c.peers.items[0]).toMatchObject({
      id: "a",
      collapsed: true,
      lastConnectedAt: 5,
    });
    expect(c.peers.items[1]).toEqual(peer("b"));
    expect(c.noteTemplate).toBe("keep me");
  });

  it("setPeersEnabled changes only enabled", async () => {
    const { app, peers } = await fresh();
    peers.upsertPeer(peer("a"));
    peers.setPeersEnabled(true);
    expect(app.loadConfig().peers.enabled).toBe(true);
    expect(app.loadConfig().peers.items).toHaveLength(1);
  });

  it("finds a peer by fingerprint", async () => {
    const { peers } = await fresh();
    peers.upsertPeer(peer("a"));
    expect(peers.findPeerByFingerprint("fp-a")?.id).toBe("a");
    expect(peers.findPeerByFingerprint("nope")).toBeNull();
  });
});

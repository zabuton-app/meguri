import { describe, expect, it } from "vitest";
import { peerTargetShared, sharedPeers } from "../peerShare.js";
import type { PeerView } from "../../../shared/ipc/schema.js";

const peer = (id: string, ws: string[]): PeerView => ({
  id,
  name: id,
  status: "online",
  lastConnectedAt: 1,
  collapsed: true,
  allId: ws.length > 1 ? `remote:${id}:all` : null,
  workspaces: ws.map((w) => ({ id: `remote:${id}:${w}`, name: w })),
  collections: [{ id: `remote:${id}:c1`, name: "c", locked: false, count: 2 }],
});
const a = peer("a", ["w1", "w2"]);
const b = peer("b", ["w3"]);
const cfg = (ids: string[], shareAll = false) => ({
  shareAll,
  sharedWorkspaceIds: ids,
});

describe("sharedPeers", () => {
  it("returns every peer without the desktop-only fields on shareAll", () => {
    const out = sharedPeers(cfg([], true), [a, b], true);
    expect(out.map((p) => p.id)).toEqual(["a", "b"]);
    expect(out[0]).not.toHaveProperty("collapsed");
    expect(out[0]).not.toHaveProperty("lastConnectedAt");
    expect(out[0].collections).toHaveLength(1);
  });

  it("skips a PC without workspaces on shareAll", () => {
    const out = sharedPeers(cfg([], true), [a, peer("e", [])], true);
    expect(out.map((p) => p.id)).toEqual(["a"]);
  });

  it("returns nothing when disabled", () => {
    expect(sharedPeers(cfg([], true), [a], false)).toEqual([]);
  });

  it("drops All and collections on a partial selection", () => {
    const [p] = sharedPeers(cfg(["remote:a:w1"]), [a, b], true);
    expect(p.workspaces.map((w) => w.id)).toEqual(["remote:a:w1"]);
    expect(p.allId).toBeNull();
    expect(p.collections).toEqual([]);
  });

  it("keeps All and collections when every workspace is checked", () => {
    const [p] = sharedPeers(cfg(["remote:a:w1", "remote:a:w2"]), [a], true);
    expect(p.allId).toBe("remote:a:all");
    expect(p.collections).toHaveLength(1);
  });

  it("omits a peer with nothing checked", () => {
    const out = sharedPeers(cfg(["remote:b:w3"]), [a, b], true);
    expect(out.map((p) => p.id)).toEqual(["b"]);
  });
});

describe("peerTargetShared", () => {
  const out = sharedPeers(cfg([], true), [a], true);
  it("accepts workspace, All and collection IDs", () => {
    expect(peerTargetShared(out, "remote:a:w1")).toBe(true);
    expect(peerTargetShared(out, "remote:a:all")).toBe(true);
    expect(peerTargetShared(out, "remote:a:c1")).toBe(true);
  });
  it("rejects an unlisted ID", () => {
    expect(peerTargetShared(out, "remote:a:w9")).toBe(false);
  });
  it("rejects All and a collection dropped by a partial selection", () => {
    const partial = sharedPeers(cfg(["remote:a:w1"]), [a], true);
    expect(peerTargetShared(partial, "remote:a:w1")).toBe(true);
    expect(peerTargetShared(partial, "remote:a:all")).toBe(false);
    expect(peerTargetShared(partial, "remote:a:c1")).toBe(false);
  });
});

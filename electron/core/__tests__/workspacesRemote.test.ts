// The active workspace can be one shared by another Meguri (a peer): the
// local Workspaces only remembers its ID and resolves no Core for it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let userData = "";
vi.mock("electron", () => ({ app: { getPath: () => userData } }));

const { Workspaces } = await import("../workspaces.js");
const { remoteWorkspaceId } = await import("../../../shared/workspaceIds.js");

const P = "6f1c2d3e-4a5b-4c6d-8e7f-0123456789ab";
const remoteId = remoteWorkspaceId(P, "ab12");
let roots: string[] = [];

beforeEach(() => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-remote-"));
  roots = [0, 1].map(() =>
    fs.mkdtempSync(path.join(os.tmpdir(), "meguri-remote-root-")),
  );
});

afterEach(() => {
  fs.rmSync(userData, { recursive: true, force: true });
  for (const r of roots) fs.rmSync(r, { recursive: true, force: true });
});

function setup() {
  const ws = new Workspaces();
  const stored = roots.map((r) => ws.addRoot(r).path);
  ws.setActive(stored[0]);
  return { ws, stored };
}

describe("Workspaces with a remote workspace active", () => {
  it("remembers the remote workspace and resolves no Core for it", () => {
    const { ws } = setup();
    ws.setActive(remoteId);
    expect(ws.activeId).toBe(remoteId);
    expect(ws.activeRemote()).toEqual({ peerId: P, hostId: "ab12" });
    expect(ws.active()).toBeNull();
    expect(ws.queryCores()).toEqual([]);
    expect(ws.isAll()).toBe(false);
    expect(ws.byId(remoteId)).toBeNull();
    expect(ws.pathOf(remoteId)).toBeNull();
    expect(ws.initError()).toBeNull();
    expect(ws.initErrorKind()).toBeNull();
  });

  it("keeps it active after the config is reloaded", () => {
    const { ws } = setup();
    ws.setActive(remoteId);
    const reloaded = new Workspaces();
    reloaded.bootstrap(null);
    expect(reloaded.activeId).toBe(remoteId);
  });

  it("opens no workspace for a remote ID left active last time", () => {
    const { ws } = setup();
    ws.setActive(remoteId);
    const reloaded = new Workspaces();
    const open = vi.spyOn(
      reloaded as unknown as { coreForPath: (p: string) => unknown },
      "coreForPath",
    );
    reloaded.bootstrap(null);
    expect(open).not.toHaveBeenCalled();
    expect(reloaded.activeId).toBe(remoteId);
  });

  it("ignores a malformed remote ID", () => {
    const { ws, stored } = setup();
    ws.setActive("remote:bad");
    expect(ws.activePath).toBe(stored[0]);
    expect(ws.activeRemote()).toBeNull();
  });

  it("leaves the remote workspace only for its own peer", () => {
    const { ws, stored } = setup();
    ws.setActive(stored[1]);
    ws.setActive(remoteId);
    ws.leaveRemote("other");
    expect(ws.activeId).toBe(remoteId);
    ws.leaveRemote(P);
    expect(ws.activePath).toBe(stored[0]);
    expect(ws.activeRemote()).toBeNull();
  });

  it("leaveRemote does nothing while a local workspace is active", () => {
    const { ws, stored } = setup();
    ws.setActive(stored[1]);
    ws.leaveRemote();
    expect(ws.activePath).toBe(stored[1]);
  });
});

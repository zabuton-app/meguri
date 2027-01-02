// Home is a virtual workspace beside "All": it has no Core of its own and its
// queries run over every registered workspace.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let userData = "";
vi.mock("electron", () => ({ app: { getPath: () => userData } }));

const { Workspaces } = await import("../workspaces.js");
const { loadConfig, updateConfig } = await import("../appConfig.js");
const { ALL_ID, HOME_ID } = await import("../../../shared/workspaceIds.js");

let roots: string[] = [];
const opened: InstanceType<typeof Workspaces>[] = [];

/** Closed after the test: Windows cannot delete a database that is open. */
function open() {
  const ws = new Workspaces();
  opened.push(ws);
  return ws;
}

beforeEach(() => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-home-"));
  roots = [0, 1].map(() =>
    fs.mkdtempSync(path.join(os.tmpdir(), "meguri-home-root-")),
  );
});

afterEach(() => {
  for (const ws of opened.splice(0)) ws.closeAll();
  fs.rmSync(userData, { recursive: true, force: true });
  for (const r of roots) fs.rmSync(r, { recursive: true, force: true });
});

function setup() {
  const ws = open();
  const stored = roots.map((r) => ws.addRoot(r).path);
  ws.setActive(stored[0]);
  return { ws, stored };
}

function restart(cliRoot: string | null = null) {
  const ws = open();
  ws.bootstrap(cliRoot);
  return ws;
}

describe("Home as a workspace", () => {
  it("is listed before All only while it is on and a workspace exists", () => {
    expect(
      open()
        .list()
        .map((w) => w.id),
    ).toEqual([ALL_ID]);
    const { ws } = setup();
    expect(
      ws
        .list()
        .slice(0, 2)
        .map((w) => w.id),
    ).toEqual([HOME_ID, ALL_ID]);
    ws.setHome({ show: false });
    expect(ws.list()[0].id).toBe(ALL_ID);
  });

  it("queries every workspace and has no Core or error of its own", () => {
    const { ws } = setup();
    ws.setActive(HOME_ID);
    expect(ws.activeId).toBe(HOME_ID);
    expect(ws.list()[0].active).toBe(true);
    expect(ws.isAll()).toBe(true);
    expect(ws.queryCores()).toHaveLength(2);
    expect(ws.active()).toBeNull();
    expect(ws.initError()).toBeNull();
    expect(ws.initErrorKind()).toBeNull();
  });

  it("leaves the active workspace alone when turned off elsewhere", () => {
    const { ws, stored } = setup();
    ws.setHome({ show: false });
    expect(ws.activePath).toBe(stored[0]);
  });

  it("moves to All when turned off while active", () => {
    const { ws } = setup();
    ws.setActive(HOME_ID);
    ws.setHome({ show: false });
    expect(ws.activeId).toBe(ALL_ID);
  });

  it("is not activated while off", () => {
    const { ws, stored } = setup();
    ws.setHome({ show: false });
    ws.setActive(HOME_ID);
    expect(ws.activePath).toBe(stored[0]);
  });

  it("is not activated without a workspace", () => {
    const ws = open();
    ws.setActive(HOME_ID);
    expect(ws.activeId).toBeNull();
  });

  it("leaves none active when the last workspace is removed", () => {
    const { ws, stored } = setup();
    ws.setActive(HOME_ID);
    ws.remove(stored[0]);
    expect(ws.activeId).toBe(HOME_ID);
    ws.remove(stored[1]);
    expect(ws.activeId).toBeNull();
  });
});

describe("the workspace at startup", () => {
  it("is the last one by default", () => {
    const { ws, stored } = setup();
    ws.setActive(stored[1]);
    expect(restart().activePath).toBe(stored[1]);
  });

  it("is Home when that was the last one", () => {
    setup().ws.setActive(HOME_ID);
    expect(restart().activeId).toBe(HOME_ID);
  });

  it("is Home with Start on Home", () => {
    setup().ws.setHome({ startOnHome: true });
    expect(restart().activeId).toBe(HOME_ID);
  });

  it("is the command line root, even with Start on Home", () => {
    const { ws, stored } = setup();
    ws.setHome({ startOnHome: true });
    expect(restart(roots[1]).activePath).toBe(stored[1]);
  });

  it("is the last one when Home is off, keeping Start on Home", () => {
    const { ws, stored } = setup();
    ws.setHome({ show: false, startOnHome: true });
    const reloaded = restart();
    expect(reloaded.activePath).toBe(stored[0]);
    expect(reloaded.home()).toEqual({ show: false, startOnHome: true });
  });

  it("is none with Start on Home and no workspace", () => {
    open().setHome({ startOnHome: true });
    expect(restart().activeId).toBeNull();
  });

  it("is All when Home was the last one but is off now", () => {
    setup().ws.setActive(HOME_ID);
    updateConfig((c) => ({ ...c, home: { ...c.home, show: false } }));
    expect(restart().activeId).toBe(ALL_ID);
  });
});

describe("the stored Home settings", () => {
  it("default to shown, not started on", () => {
    expect(loadConfig().home).toEqual({ show: true, startOnHome: false });
  });

  it("fall back one by one when unreadable", () => {
    updateConfig((c) => ({
      ...c,
      home: { show: "x", startOnHome: true } as unknown as typeof c.home,
    }));
    expect(loadConfig().home).toEqual({ show: true, startOnHome: true });
  });
});

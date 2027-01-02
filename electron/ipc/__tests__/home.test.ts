// Home's settings and status, called as the renderer does.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IpcContext } from "../context.js";

let userData = "";
const handlers = vi.hoisted(
  () => new Map<string, (event: unknown, raw: unknown) => unknown>(),
);
vi.mock("electron", () => ({
  app: { getPath: () => userData },
  dialog: {},
  ipcMain: {
    handle: (channel: string, fn: (event: unknown, raw: unknown) => unknown) =>
      handlers.set(channel, fn),
  },
}));

const { Workspaces } = await import("../../core/workspaces.js");
const { ALL_ID, HOME_ID } = await import("../../../shared/workspaceIds.js");
const { setRendererIndex } = await import("../../core/appUrl.js");
const { updateConfig, withSettings } = await import("../../core/appConfig.js");
const { registerHomeHandlers } = await import("../home.js");
const { registerStatusHandlers } = await import("../status.js");
const { registerWorkspaceHandlers } = await import("../workspaces.js");

// The app's own page, which handle() checks each call comes from.
const index = path.join(__dirname, "index.html");
setRendererIndex(index);
const sender = { senderFrame: { url: pathToFileURL(index).href } };
const invoke = async (channel: string, input?: unknown) =>
  handlers.get(channel)!(sender, input);

let root = "";
let ws: InstanceType<typeof Workspaces>;
const emit = vi.fn();
const start = vi.fn();

beforeEach(() => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-home-ipc-"));
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-home-ipc-root-"));
  ws = new Workspaces();
  ws.addRoot(root);
  emit.mockClear();
  start.mockClear();
  const ctx = {
    ws,
    emit,
    scans: { start },
    mediaBase: () => "http://media",
    isDevMode: () => false,
    libraryRestoredFrom: () => null,
  } as unknown as IpcContext;
  registerHomeHandlers(ctx);
  registerStatusHandlers(ctx);
  registerWorkspaceHandlers(ctx);
});

afterEach(() => {
  // Windows cannot delete a database that is open.
  ws.closeAll();
  fs.rmSync(userData, { recursive: true, force: true });
  fs.rmSync(root, { recursive: true, force: true });
});

describe("Home over IPC", () => {
  it("switches to Home without scanning", async () => {
    await invoke("workspace_switch", { id: HOME_ID });
    expect(ws.activeId).toBe(HOME_ID);
    expect(start).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith("workspace:changed", {
      activeId: HOME_ID,
    });
  });

  it("reports Home as the active workspace", async () => {
    ws.setActive(HOME_ID);
    expect(await invoke("app_status")).toMatchObject({
      root: "Home",
      ready: true,
      workspaceId: HOME_ID,
      initError: null,
    });
  });

  it("answers what was stored and moves off Home when it is turned off", async () => {
    expect(await invoke("home_settings_get")).toEqual({
      show: true,
      startOnHome: false,
    });
    ws.setActive(HOME_ID);
    expect(await invoke("home_settings_set", { show: false })).toEqual({
      show: false,
      startOnHome: false,
    });
    expect(emit).toHaveBeenCalledWith("workspace:changed", {
      activeId: ALL_ID,
    });
  });
});

describe("Home's layout", () => {
  const a = { id: "a", query: "added", view: "grid", x: 0, y: 0, w: 2, h: 1 };
  const unknown = { ...a, id: "b", view: "hologram" };
  const store = (layout: unknown) =>
    withSettings((db) =>
      db
        .prepare("INSERT OR REPLACE INTO app_settings VALUES (?, ?)")
        .run("homeLayout", JSON.stringify(layout)),
    );
  const stored = () =>
    withSettings((db) =>
      JSON.parse(
        db
          .prepare("SELECT value FROM app_settings WHERE key = 'homeLayout'")
          .pluck()
          .get() as string,
      ),
    )?.value as unknown;

  it("is null until it is changed", async () => {
    expect(await invoke("home_layout_get")).toBeNull();
  });

  it("is kept, an empty one too", async () => {
    for (const layout of [[a, { ...a, id: "s", query: "saved:x" }], [], null]) {
      await invoke("home_layout_set", layout);
      expect(await invoke("home_layout_get")).toEqual(layout);
    }
  });

  it("loses only the modules that cannot be read, and only when read", async () => {
    const layout = [a, unknown, { ...a, id: "c", x: 3 }, { ...a }];
    store(layout);
    expect(await invoke("home_layout_get")).toEqual([a]);
    // A newer version wrote it: changing something else leaves it alone.
    updateConfig((c) => ({ ...c, noteTemplate: "x" }));
    expect(stored()).toEqual(layout);
  });

  it("is the default again when no module can be read", async () => {
    store([unknown]);
    expect(await invoke("home_layout_get")).toBeNull();
    store("nonsense");
    expect(await invoke("home_layout_get")).toBeNull();
  });

  it("refuses a layout that does not fit", async () => {
    await expect(invoke("home_layout_set", [{ ...a, w: 5 }])).rejects.toThrow();
    await expect(invoke("home_layout_set", [{ ...a, x: 3 }])).rejects.toThrow();
    await expect(invoke("home_layout_set", [a, a])).rejects.toThrow();
  });
});

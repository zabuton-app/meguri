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

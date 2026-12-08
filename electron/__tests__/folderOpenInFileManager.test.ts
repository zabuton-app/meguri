// "Open in file manager" on a folder of the folder view, through the real
// handler: what each OS is asked to do with the directory.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let userData = "";
const handlers = new Map<string, (event: unknown, raw: unknown) => unknown>();
const openPath = vi.fn<(target: string) => Promise<string>>(() =>
  Promise.resolve(""),
);
const showItemInFolder = vi.fn<(target: string) => void>();
const spawn = vi.fn<(cmd: string, args: string[], opts: unknown) => unknown>(
  () => ({ on: () => {}, unref: () => {} }),
);
vi.mock("electron", () => ({
  app: { getPath: () => userData },
  ipcMain: {
    handle: (channel: string, fn: (event: unknown, raw: unknown) => unknown) =>
      handlers.set(channel, fn),
  },
  shell: {
    openPath: (target: string) => openPath(target),
    showItemInFolder: (target: string) => showItemInFolder(target),
  },
}));
vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  spawn: (cmd: string, args: string[], opts: unknown) => spawn(cmd, args, opts),
}));

const { Workspaces } = await import("../core/workspaces.js");
const { registerShellHandlers } = await import("../ipc/shell.js");
const { setRendererIndex } = await import("../core/appUrl.js");
type IpcContext = import("../ipc/context.js").IpcContext;

const rendererIndex = path.join(os.tmpdir(), "meguri-app", "index.html");
setRendererIndex(rendererIndex);
const fromApp = { senderFrame: { url: pathToFileURL(rendererIndex).href } };

const platform = process.platform;
function onPlatform(value: NodeJS.Platform): void {
  Object.defineProperty(process, "platform", { value, configurable: true });
}

let root = "";
let ws: InstanceType<typeof Workspaces>;

beforeEach(() => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-open-folder-"));
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "meguri-r-")));
  fs.mkdirSync(path.join(root, "Viewer.app", "Contents"), { recursive: true });
  fs.mkdirSync(path.join(root, "photos"));
  handlers.clear();
  openPath.mockClear();
  showItemInFolder.mockClear();
  spawn.mockClear();
  ws = new Workspaces();
  ws.add(root);
  ws.setActive(root);
  registerShellHandlers({ ws } as unknown as IpcContext);
});

afterEach(() => {
  onPlatform(platform);
  ws.closeAll();
  for (const dir of [userData, root]) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const openFolder = (folder: string) =>
  handlers.get("folder_open_in_file_manager")!(fromApp, {
    workspaceId: ws.activeId,
    path: folder,
  });

describe("folder_open_in_file_manager", () => {
  it.each(["Viewer.app", "photos"])(
    "reveals %s in Finder on macOS rather than opening it",
    async (folder) => {
      onPlatform("darwin");
      await openFolder(folder);
      expect(showItemInFolder).toHaveBeenCalledWith(path.join(root, folder));
      expect(spawn).not.toHaveBeenCalled();
      expect(openPath).not.toHaveBeenCalled();
    },
  );

  it("hands the directory to xdg-open on Linux", async () => {
    onPlatform("linux");
    await openFolder("photos");
    expect(spawn).toHaveBeenCalledWith(
      "xdg-open",
      [path.join(root, "photos")],
      expect.objectContaining({ detached: true }),
    );
    expect(showItemInFolder).not.toHaveBeenCalled();
  });

  it("opens the directory with openPath on Windows", async () => {
    onPlatform("win32");
    await openFolder("photos");
    expect(openPath).toHaveBeenCalledWith(path.join(root, "photos"));
    expect(spawn).not.toHaveBeenCalled();
  });
});

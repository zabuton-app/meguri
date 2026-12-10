// contact_sheet_save (#699) through its real handler: the renderer's JPEG is
// written where the user picked, always with a .jpg extension.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let userData = "";
const saveDialog = vi.fn();
const handlers = new Map<string, (event: unknown, raw: unknown) => unknown>();
vi.mock("electron", () => ({
  app: { getPath: () => userData },
  dialog: { showSaveDialog: (...a: unknown[]) => saveDialog(...a) },
  ipcMain: {
    handle: (channel: string, fn: (event: unknown, raw: unknown) => unknown) =>
      handlers.set(channel, fn),
  },
  shell: {},
}));

const { Workspaces } = await import("../core/workspaces.js");
const { registerThumbHandlers } = await import("../ipc/thumbs.js");
const { insertFile } = await import("../core/__tests__/helpers.js");
const { setRendererIndex } = await import("../core/appUrl.js");
type IpcContext = import("../ipc/context.js").IpcContext;

const rendererIndex = path.join(os.tmpdir(), "meguri-app", "index.html");
setRendererIndex(rendererIndex);
const fromApp = { senderFrame: { url: pathToFileURL(rendererIndex).href } };
const invoke = (channel: string, payload?: unknown) => {
  const fn = handlers.get(channel);
  if (!fn) throw new Error(`no handler for ${channel}`);
  return fn(fromApp, payload);
};

let root = "";
let out = "";
let ws: InstanceType<typeof Workspaces>;
let fileId = 0;
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

beforeEach(() => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-sheet-"));
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "meguri-r-")));
  out = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-out-"));
  fs.writeFileSync(path.join(root, "clip.mp4"), "video");
  handlers.clear();
  saveDialog.mockReset();
  ws = new Workspaces();
  ws.add(root);
  ws.setActive(root);
  const core = ws.active()!;
  fileId = insertFile(core.db, core.rootId, { relPath: "clip.mp4", root });
  registerThumbHandlers({
    ws,
    emit: () => {},
    mainWindow: () => null,
  } as unknown as IpcContext);
});

afterEach(() => {
  ws.closeAll();
  for (const dir of [userData, root, out]) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const save = () =>
  invoke("contact_sheet_save", {
    id: fileId,
    workspaceId: ws.activeId,
    data: jpeg,
  }) as Promise<{ saved: boolean; path: string | null }>;

describe("contact_sheet_save", () => {
  it("offers a name after the video and writes the bytes there", async () => {
    const dest = path.join(out, "sheet.jpg");
    saveDialog.mockResolvedValue({ canceled: false, filePath: dest });

    await expect(save()).resolves.toEqual({ saved: true, path: dest });

    expect(fs.readFileSync(dest)).toEqual(Buffer.from(jpeg));
    const opts = saveDialog.mock.calls[0][1] as { defaultPath: string };
    expect(path.basename(opts.defaultPath)).toBe("clip_contact-sheet.jpg");
  });

  it("gives another name a .jpg extension without overwriting", async () => {
    fs.writeFileSync(path.join(out, "sheet.jpg"), "older");
    saveDialog.mockResolvedValue({
      canceled: false,
      filePath: path.join(out, "sheet.png"),
    });

    const res = await save();

    expect(res.path).toBe(path.join(out, "sheet (1).jpg"));
    expect(fs.readFileSync(path.join(out, "sheet.jpg"), "utf8")).toBe("older");
    expect(fs.readFileSync(res.path!)).toEqual(Buffer.from(jpeg));
  });

  it("writes nothing when the dialog is canceled", async () => {
    saveDialog.mockResolvedValue({ canceled: true, filePath: "" });

    await expect(save()).resolves.toEqual({ saved: false, path: null });
    expect(fs.readdirSync(out)).toEqual([]);
  });
});

import { clipboard, nativeImage, shell } from "electron";
import { spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import path from "node:path";
import type { Core } from "../core/index.js";
import { handle } from "../core/ipcHandler.js";
import log from "../core/logger.js";
import { folderDirInsideRoot, folderPathUnderRoot } from "../core/paths.js";
import * as q from "../core/queries.js";
import { kindForExt } from "../core/scan.js";
import { mediaFileOf } from "../core/tags.js";
import type { IpcContext } from "./context.js";
import { bulkTargetCores, coreById, ensureFileInsideRoot } from "./helpers.js";

// Launch an external file/URL in a fully detached child process.
// shell.openPath leaves the spawned process attached to Electron's process
// tree; on Wayland/Hyprland that makes the launched app's window a child of
// Meguri and blocks the main window until the external app closes.
// Windows uses shell.openPath directly: ShellExecuteExW doesn't reproduce the
// child-process attachment issue, and routing through cmd.exe /c start would
// open a command-injection surface for filenames containing &/|/^/( etc.
export function openDetached(target: string): void {
  if (process.platform === "win32") {
    void shell.openPath(target);
    return;
  }
  const cmd = process.platform === "darwin" ? "open" : "xdg-open";
  const child = spawn(cmd, [target], { detached: true, stdio: "ignore" });
  child.on("error", (e) => {
    log.error("[openDetached] failed to launch", cmd, target, e);
  });
  child.unref();
}

/**
 * What open_external hands to the OS for a file: the checked canonical path,
 * once it is a regular file with an extension of the kind it was indexed as.
 * The OS chooses what to run from the file itself, so a link in the folder
 * that now leads to an app bundle or a script elsewhere in the root must not
 * reach it.
 */
export async function externalOpenTarget(c: Core, id: number): Promise<string> {
  const real = await ensureFileInsideRoot(c, id);
  const file = mediaFileOf(c.db, id);
  if (
    !file ||
    kindForExt(path.extname(real).slice(1)) !== file.kind ||
    !(await stat(real)).isFile()
  )
    throw new Error("file not found");
  return real;
}

export function registerShellHandlers(ctx: IpcContext): void {
  const { ws } = ctx;

  handle("open_external", async ({ id, workspaceId }) => {
    const c = coreById(ws, workspaceId);
    openDetached(await externalOpenTarget(c, id));
    q.recordPlay(c.db, id, "external", null);
    ws.removeFromWatchLater(workspaceId, id);
  });

  handle("open_folder", async ({ id, workspaceId }) => {
    const abs = await ensureFileInsideRoot(coreById(ws, workspaceId), id);
    shell.showItemInFolder(abs);
  });

  handle("drag_files", async (targets, event) => {
    const files: string[] = [];
    for (const { core, fileIds } of bulkTargetCores(ws, targets)) {
      for (const id of fileIds) {
        const file = await ensureFileInsideRoot(core, id);
        if (!(await stat(file)).isFile()) throw new Error("file not found");
        files.push(file);
      }
    }
    // Resolve the entire selection before starting the OS drag. A stale or
    // out-of-root entry must not silently turn this into a partial drag.
    const icon = nativeImage.createFromBuffer(
      Buffer.from(ctx.logos.tray.dark, "base64"),
    );
    event.sender.startDrag({
      file: files[0],
      files: [...new Set(files)],
      icon,
    });
  });

  // A folder of the folder view, in the default file manager. Opened detached
  // like a media file (see openDetached): xdg-open and Explorer hand a
  // directory to the file manager. macOS does not for a package: `open` on an
  // app bundle (or another directory LaunchServices treats as a document)
  // launches it, and the scan walks into bundles, so the folder is revealed in
  // Finder instead. Windows' openPath reports failure as a string rather than
  // rejecting, so it is checked here for the renderer to show; the detached
  // spawn elsewhere cannot report back and only logs.
  handle("folder_open_in_file_manager", async ({ workspaceId, path }) => {
    const c = coreById(ws, workspaceId);
    const dir = await folderDirInsideRoot(c.root, path);
    if (!dir) throw new Error("folder not found");
    if (process.platform === "darwin") {
      shell.showItemInFolder(dir);
      return;
    }
    if (process.platform === "win32") {
      const error = await shell.openPath(dir);
      if (error) throw new Error(error);
      return;
    }
    openDetached(dir);
  });

  // The folder's path as the user knows it (the configured root, links left
  // as they are), once it is confirmed to be a real directory inside the root.
  // clipboard.writeText returns a promise since Electron 45: awaited, so a
  // failure reaches the renderer instead of going unhandled.
  handle("folder_copy_path", async ({ workspaceId, path }) => {
    const c = coreById(ws, workspaceId);
    if (!(await folderDirInsideRoot(c.root, path)))
      throw new Error("folder not found");
    await clipboard.writeText(folderPathUnderRoot(c.root, path));
  });

  handle("copy_file_path", async ({ id, workspaceId }) => {
    const abs = await ensureFileInsideRoot(coreById(ws, workspaceId), id);
    await clipboard.writeText(abs);
  });

  // Open an arbitrary external URL (e.g. the support/donation link). Only
  // http(s) plus the MS Store deep link (update notification on Store installs)
  // are allowed.
  handle("open_url", ({ url }) => {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error("invalid url");
    }
    const allowed = ["http:", "https:", "ms-windows-store:"];
    if (!allowed.includes(parsed.protocol)) {
      throw new Error("unsupported protocol");
    }
    return shell.openExternal(parsed.toString()).catch(() => {
      // Recorded download URLs can contain credentials in their query strings.
      throw new Error("could not open external URL");
    });
  });

  handle("open_devtools", () => {
    if (!ctx.isDevMode()) return false;
    ctx.mainWindow()?.webContents.openDevTools({ mode: "right" });
    return true;
  });
}

// A file the OS asks the app to open ("Open with", #634): picked from the
// command line of the first launch or of a second instance, or handed over by
// macOS's open-file, then routed to the view that shows it.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Core } from "./index.js";
import { isInsideRealRoot, realpathForRootCheck } from "./paths.js";
import type { OpenedFileTarget } from "../../shared/ipc/channels.js";

export interface ArgvContext {
  /** What relative paths are resolved against: the launching process's. */
  cwd: string;
  /**
   * How many arguments after the executable are the launch's own rather than
   * the user's: 1 in development, where Electron is given the app's path.
   * Counted among the arguments that are not flags, since Chromium may put
   * its switches anywhere in a second instance's argv.
   */
  appArgs: number;
  /** The app's URL scheme (meguri), whose URLs are not files. */
  urlScheme: string;
}

/**
 * The first argument that names an existing file, as an absolute path, or
 * null. Flags, the app's own URLs and folders are skipped: a folder is a scan
 * root (resolveCliRoot() in app.ts). A `file://` URL is accepted too, since
 * Linux's .desktop file passes `%U`.
 */
export function openedFileFromArgv(
  argv: readonly string[],
  { cwd, appArgs, urlScheme }: ArgvContext,
): string | null {
  let launchArgs = appArgs;
  for (const arg of argv.slice(1)) {
    if (!arg || arg.startsWith("-")) continue;
    if (launchArgs > 0) {
      launchArgs--;
      continue;
    }
    if (arg.startsWith(`${urlScheme}:`)) continue;
    let file: string;
    if (arg.startsWith("file:")) {
      try {
        file = fileURLToPath(arg);
      } catch {
        continue;
      }
    } else {
      file = path.resolve(cwd, arg);
    }
    if (isFile(file)) return file;
  }
  return null;
}

export function isFile(p: string): boolean {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

/**
 * The first registered workspace that holds `file` and has indexed it, or
 * null when none has: the file is then for the standalone view (#635).
 * `openCore` is Workspaces.byId(); only the workspaces whose root holds the
 * file are opened.
 */
export async function routeOpenedFile(
  file: string,
  roots: readonly { id: string; path: string }[],
  openCore: (id: string) => Core | null,
): Promise<OpenedFileTarget | null> {
  let realFile: string;
  try {
    realFile = await realpathForRootCheck(file);
  } catch {
    return null;
  }
  for (const root of roots) {
    let realRoot: string;
    try {
      realRoot = await realpathForRootCheck(root.path);
    } catch {
      continue;
    }
    if (!isInsideRealRoot(realFile, realRoot)) continue;
    const core = openCore(root.id);
    if (!core) continue;
    const rel = path.relative(realRoot, realFile);
    // The scan stores rel_path with "/" on every platform.
    const relPath = path.sep === "/" ? rel : rel.split(path.sep).join("/");
    const row = core.db
      .prepare(
        "SELECT id FROM files WHERE root_id = ? AND rel_path = ? AND deleted_at IS NULL",
      )
      .get(core.rootId, relPath) as { id: number } | undefined;
    if (row) return { workspaceId: root.id, fileId: row.id };
  }
  return null;
}

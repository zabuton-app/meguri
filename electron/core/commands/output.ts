// Where a command writes its `{output:…}` file. The program writes a hidden
// temporary file in the output folder (next to the original, or the command's
// outputDir), and only a run that succeeds moves it to its real name, so:
// - an existing file is never overwritten (the program never sees its name);
// - a failed or cancelled run leaves nothing half-written under a real name;
// - a scan in the meantime skips it, as it skips every name starting with ".".
// The temporary name keeps the extension, since ffmpeg picks the format from it,
// but not the original's name: a long name plus the marker would pass the
// 255-byte limit of a file name where the final name fits.
import { randomBytes } from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import log from "../logger.js";
import { isInsideRealRoot, realpathForRootCheck } from "../paths.js";

/** No free name within this many tries is not a folder worth searching. */
const MAX_NAME_TRIES = 10_000;

export class MissingOutputError extends Error {
  constructor() {
    super("the command did not write its output file");
  }
}

export interface PendingOutput {
  /** What the program is told to write. */
  readonly tmp: string;
  /** Moves the written file to the first free name ("clip.mov",
   *  "clip (1).mov", …) and returns that path. */
  finalize(): Promise<string>;
  /** Removes the temporary file, if the program wrote any. */
  discard(): Promise<void>;
}

function errorCode(e: unknown): string | undefined {
  return (e as NodeJS.ErrnoException | null)?.code;
}

export class OutputFolderError extends Error {}

/** The folder `{output:…}` writes to for the file at `original`: its own
 *  folder, or `outputDir`, absolute or relative to that folder. */
export function outputFolder(original: string, outputDir?: string): string {
  const own = path.dirname(original);
  return outputDir === undefined ? own : path.resolve(own, outputDir);
}

/**
 * Whether the output folder is there: "create" when it is not but will be
 * made, which only a relative outputDir inside the file's own folder is;
 * "missing" also when something that is not a folder has its name. Any other
 * that is missing may be on a drive that is not mounted, where creating it
 * would write onto the mount point, the system disk: an absolute one, or a
 * relative one that climbs out with "..". A relative one inside the file's
 * folder is "missing" as well when a link on its way leads out of that folder.
 */
export type OutputFolderState = "exists" | "create" | "missing";

/** Whether `outputDir` stays inside the file's own folder, which exists, so
 *  that creating what is missing below it cannot land on a mount point. */
function staysInside(outputDir: string): boolean {
  if (path.isAbsolute(outputDir)) return false;
  const normal = path.normalize(outputDir);
  return normal !== ".." && !normal.startsWith(`..${path.sep}`);
}

/** The file's own folder, for a `dir` that is `outputDir` resolved from it. */
function ownFolder(dir: string, outputDir: string): string {
  const depth = path
    .normalize(outputDir)
    .split(path.sep)
    .filter((part) => part !== "" && part !== ".").length;
  return path.resolve(dir, ...Array<string>(depth).fill(".."));
}

/**
 * The canonical path of `folder` (an existing part of the output folder's
 * path) when it is still inside the file's own folder once links are
 * resolved, or null. Only asked of a relative outputDir that stays inside as
 * written: a link named like it, in a shared or synced folder, must not send
 * the output elsewhere. One that is absolute or climbs out names its place
 * itself.
 */
async function realInsideOwnFolder(
  folder: string,
  dir: string,
  outputDir: string,
): Promise<string | null> {
  try {
    const [real, realOwn] = await Promise.all([
      realpathForRootCheck(folder),
      realpathForRootCheck(ownFolder(dir, outputDir)),
    ]);
    return isInsideRealRoot(real, realOwn) ? real : null;
  } catch {
    return null;
  }
}

export async function outputFolderState(
  dir: string,
  outputDir?: string,
): Promise<OutputFolderState> {
  // The folder itself, or the nearest part of its path that is there.
  // Something else under that name, or a file part way down, can neither be
  // written into nor created below.
  let existing = dir;
  for (;;) {
    try {
      const isFolder = (await fsp.stat(existing)).isDirectory();
      if (!isFolder) return "missing";
      break;
    } catch (e) {
      if (errorCode(e) !== "ENOENT" && errorCode(e) !== "ENOTDIR") throw e;
    }
    const up = path.dirname(existing);
    if (up === existing) break;
    existing = up;
  }
  const inside = outputDir !== undefined && staysInside(outputDir);
  if (inside && !(await realInsideOwnFolder(existing, dir, outputDir)))
    return "missing";
  if (existing === dir) return "exists";
  return inside ? "create" : "missing";
}

/** Makes the output folder ready for a run: creates it when its state says
 *  so, and refuses when it is missing. Returns the folder's canonical path,
 *  the one checked, for the output to be written to. */
export async function prepareOutputFolder(
  dir: string,
  outputDir?: string,
): Promise<string> {
  const state = await outputFolderState(dir, outputDir);
  if (state === "missing")
    throw new OutputFolderError(`the output folder does not exist: ${dir}`);
  if (state === "create") await fsp.mkdir(dir, { recursive: true });
  if (outputDir === undefined || !staysInside(outputDir))
    return realpathForRootCheck(dir);
  // mkdir follows a link put on the way in the meantime: check the folder as
  // it now is, and hand on the path checked.
  const real = await realInsideOwnFolder(dir, dir, outputDir);
  if (!real)
    throw new OutputFolderError(
      `the output folder leads out of the file's folder: ${dir}`,
    );
  return real;
}

/** The name `finalize` tries `n`th: "clip.mov", "clip (1).mov", … */
function candidateName(stem: string, ext: string, n: number): string {
  return n === 0 ? `${stem}${ext}` : `${stem} (${n})${ext}`;
}

async function exists(file: string): Promise<boolean> {
  try {
    await fsp.lstat(file);
    return true;
  } catch (e) {
    if (errorCode(e) === "ENOENT" || errorCode(e) === "ENOTDIR") return false;
    throw e;
  }
}

/**
 * The names `finalize` would give the outputs of `originals`, run one after
 * another into `dirs[i]`: the first free one, counting both the files there
 * now and the names the earlier ones of the list take. A plan: a file that
 * appears before a run finishes moves its number.
 */
export async function planOutputNames(
  originals: string[],
  dirs: string[],
  ext: string,
): Promise<string[]> {
  const taken = new Set<string>();
  const names: string[] = [];
  for (const [i, original] of originals.entries()) {
    const stem = path.parse(original).name;
    let name: string | null = null;
    for (let n = 0; n < MAX_NAME_TRIES && name === null; n++) {
      const candidate = path.join(dirs[i], candidateName(stem, ext, n));
      if (!taken.has(candidate) && !(await exists(candidate))) name = candidate;
    }
    if (name === null) throw new Error("no free name for the output file");
    taken.add(name);
    names.push(path.basename(name));
  }
  return names;
}

/** The names of the temporary files below; anything else, hidden or not, is
 *  the user's. */
const TEMPORARY_NAME = /^\.meguri-part-[0-9a-f]{12}\.[A-Za-z0-9]{1,16}$/;

function temporaryName(ext: string): string {
  return `.meguri-part-${randomBytes(6).toString("hex")}${ext}`;
}

/**
 * Removes the temporary files an earlier run left in `dir`: one the app quit
 * or crashed in the middle of, or one Windows still held when the run tried
 * to remove it. Runs one at a time in one app, so any there when a run starts
 * is a leftover. Hidden, so scans skip them and the user would not see them.
 */
export async function removeLeftovers(dir: string): Promise<void> {
  let names: string[];
  try {
    names = await fsp.readdir(dir);
  } catch (e) {
    if (errorCode(e) === "ENOENT" || errorCode(e) === "ENOTDIR") return;
    throw e;
  }
  for (const name of names) {
    if (!TEMPORARY_NAME.test(name)) continue;
    await fsp.rm(path.join(dir, name), { force: true }).catch((e: unknown) => {
      log.warn("[commands] could not remove a leftover", name, e);
    });
  }
}

/** An output with extension `ext` (".mov") for the file at `original`,
 *  written into `dir`, which must exist. */
export function pendingOutput(
  original: string,
  ext: string,
  dir: string = path.dirname(original),
): PendingOutput {
  const stem = path.parse(original).name;
  const tmp = path.join(dir, temporaryName(ext));
  return {
    tmp,
    async finalize() {
      try {
        await fsp.lstat(tmp);
      } catch (e) {
        if (errorCode(e) === "ENOENT") throw new MissingOutputError();
        throw e;
      }
      for (let n = 0; n < MAX_NAME_TRIES; n++) {
        const target = path.join(dir, candidateName(stem, ext, n));
        if (await moveWithoutOverwrite(tmp, target)) return target;
      }
      throw new Error("no free name for the output file");
    },
    async discard() {
      await fsp.rm(tmp, { force: true });
    },
  };
}

/**
 * Moves `from` to `to` unless `to` exists; false when it does. rename()
 * replaces an existing file (on POSIX, and on Windows as Node calls it), so the
 * move is a hard link, which fails on an existing name, then an unlink.
 * File systems without hard links (FAT32, exFAT, some network shares) fall
 * back to a check and a rename: another program creating the same name in
 * between could lose its file, which Meguri itself never does, since its jobs
 * run one at a time.
 */
async function moveWithoutOverwrite(
  from: string,
  to: string,
): Promise<boolean> {
  try {
    await fsp.link(from, to);
  } catch (e) {
    if (errorCode(e) === "EEXIST") return false;
    try {
      await fsp.lstat(to);
      return false;
    } catch (statError) {
      if (errorCode(statError) !== "ENOENT") throw statError;
    }
    await fsp.rename(from, to);
    return true;
  }
  try {
    await fsp.unlink(from);
  } catch (e) {
    // The new file is there under its name; what is left is a second name
    // for it, hidden, which scans skip.
    log.warn("[commands] could not remove the temporary name", from, e);
  }
  return true;
}

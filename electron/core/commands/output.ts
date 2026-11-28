// Where a command writes its `{output:…}` file. The program writes a hidden
// temporary file next to the original, and only a run that succeeds moves it
// to its real name, so:
// - an existing file is never overwritten (the program never sees its name);
// - a failed or cancelled run leaves nothing half-written under a real name;
// - a scan in the meantime skips it, as it skips every name starting with ".".
// The temporary name keeps the extension, since ffmpeg picks the format from it.
import { randomBytes } from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";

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

/** An output with extension `ext` (".mov") for the file at `original`. */
export function pendingOutput(original: string, ext: string): PendingOutput {
  const dir = path.dirname(original);
  const stem = path.parse(original).name;
  const tmp = path.join(
    dir,
    `.${stem}.meguri-part-${randomBytes(6).toString("hex")}${ext}`,
  );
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
        const target = path.join(
          dir,
          n === 0 ? `${stem}${ext}` : `${stem} (${n})${ext}`,
        );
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
  await fsp.unlink(from);
  return true;
}

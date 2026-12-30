// Pets in the Codex format: a folder with a pet.json and a spritesheet. They
// are looked for in <userData>/pets and in Codex's own pets folder, which is
// only ever read. This module finds and checks them; the pick is the
// renderer's preference and the sheets go out through the media server. Kept
// free of the electron import so the tests can drive it on a temp dir.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PetEntry } from "../../shared/ipc/schema.js";
import log from "./logger.js";
import { isInsideRealRoot, realpathForRootCheck } from "./paths.js";

export const PETS_DIR = "pets";

/** A manifest is a few lines and a sheet a few MB: far more is not a pet. */
const MAX_MANIFEST_BYTES = 64 * 1024;
const MAX_SHEET_BYTES = 20 * 1024 * 1024;
/** Longest display name taken from a manifest. */
const MAX_NAME = 64;
const DEFAULT_SHEET = "spritesheet.webp";

/** The pets folder of each source. */
export type PetRoots = Record<PetEntry["source"], string>;

export function petRoots(
  dataDir: string,
  env: NodeJS.ProcessEnv = process.env,
  home: string = os.homedir(),
): PetRoots {
  return {
    meguri: path.join(dataDir, PETS_DIR),
    // An empty CODEX_HOME counts as unset.
    codex: path.join(env.CODEX_HOME || path.join(home, ".codex"), PETS_DIR),
  };
}

/** Every usable pet, by name. A folder that is not one is logged and skipped. */
export async function listPets(roots: PetRoots): Promise<PetEntry[]> {
  const sources = Object.keys(roots) as PetEntry["source"][];
  const found = await Promise.all(
    sources.map(async (source) => {
      const folders = await petFolders(roots[source]);
      return Promise.all(
        folders.map(async (folder): Promise<PetEntry | null> => {
          const pet = await readPet(path.join(roots[source], folder));
          return (
            pet && {
              id: `${source}:${folder}`,
              source,
              name: pet.name ?? folder,
              version: pet.version,
            }
          );
        }),
      );
    }),
  );
  return found
    .flat()
    .filter((pet) => pet !== null)
    .sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
}

/**
 * The canonical path of a pet's sheet, or null when there is no such pet. The
 * id comes from a URL: its folder is only used once it is found in the
 * listing, so it cannot name anything else.
 */
export async function findPetSheet(
  roots: PetRoots,
  id: string,
): Promise<string | null> {
  const colon = id.indexOf(":");
  const source = id.slice(0, colon);
  if (source !== "meguri" && source !== "codex") return null;
  const folder = id.slice(colon + 1);
  if (!(await petFolders(roots[source])).includes(folder)) return null;
  return (await readPet(path.join(roots[source], folder)))?.sheet ?? null;
}

/** The entries of a pets folder that may be pets. Empty if it is missing. */
async function petFolders(root: string): Promise<string[]> {
  try {
    const entries = await fs.promises.readdir(root, { withFileTypes: true });
    return entries
      .filter(
        (e) =>
          !e.name.startsWith(".") && (e.isDirectory() || e.isSymbolicLink()),
      )
      .map((e) => e.name);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") {
      log.warn("[codexPets] failed to list", root, e);
    }
    return [];
  }
}

interface Pet {
  name: string | null;
  /** Canonical path of the sheet. */
  sheet: string;
  version: string;
}

/**
 * The real path of a file a pet names, which has to be inside its folder. The
 * path as written is checked before the disk is touched: a pet comes from
 * anywhere, and on Windows merely looking at \\host\share connects to that
 * host. Resolving it then catches links.
 */
async function fileInside(realDir: string, name: string): Promise<string> {
  const written = path.resolve(realDir, name);
  if (isInsideRealRoot(written, realDir)) {
    const real = await realpathForRootCheck(written);
    if (isInsideRealRoot(real, realDir)) return real;
  }
  throw new Error(`${name} is outside the pet's folder`);
}

/** One pet's folder, checked; null (and a line in the log) if it is unusable. */
async function readPet(dir: string): Promise<Pet | null> {
  try {
    // The folder itself may be a link; what counts is where the sheet is
    // relative to the folder it leads to.
    const realDir = await realpathForRootCheck(dir);
    const manifestPath = await fileInside(realDir, "pet.json");
    await statFile(manifestPath, MAX_MANIFEST_BYTES);
    const text = await fs.promises.readFile(manifestPath, "utf8");
    const manifest: unknown = JSON.parse(text.replace(/^\uFEFF/, ""));
    if (
      typeof manifest !== "object" ||
      manifest === null ||
      Array.isArray(manifest)
    ) {
      throw new Error("pet.json is not an object");
    }
    const { displayName, spritesheetPath = DEFAULT_SHEET } = manifest as Record<
      string,
      unknown
    >;
    if (
      typeof spritesheetPath !== "string" ||
      !/\.(webp|png)$/i.test(spritesheetPath)
    ) {
      throw new Error("spritesheetPath is not a .webp or .png file");
    }
    const sheet = await fileInside(realDir, spritesheetPath);
    const stat = await statFile(sheet, MAX_SHEET_BYTES);
    const name =
      typeof displayName === "string"
        ? displayName.trim().slice(0, MAX_NAME)
        : "";
    return {
      name: name || null,
      sheet,
      version: `${Math.trunc(stat.mtimeMs)}-${stat.size}`,
    };
  } catch (e) {
    log.warn(
      "[codexPets] skipped",
      dir,
      e instanceof Error ? e.message : String(e),
    );
    return null;
  }
}

/** Stat before opening: reading a named pipe would never return. */
async function statFile(file: string, maxBytes: number): Promise<fs.Stats> {
  const stat = await fs.promises.stat(file);
  if (!stat.isFile()) throw new Error(`${path.basename(file)} is not a file`);
  if (stat.size > maxBytes) {
    throw new Error(`${path.basename(file)} is too large`);
  }
  return stat;
}

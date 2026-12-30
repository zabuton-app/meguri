// Where the overview video's working files go. Everything is under one
// directory outside Git: OVERVIEW_WORK, or .work/ next to this file.
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

export const workDir = path.resolve(
  process.env.OVERVIEW_WORK || path.join(here, ".work"),
);
/** The sample library, as fetch-media.mjs leaves it. */
export const libraryDir = path.join(workDir, "library");
/** Mounted at /mnt while recording (isolate.sh): the library the app sees. */
export const mountDir = path.join(workDir, "mnt");
export const themesDir = path.join(workDir, "themes");
export const capturesDir = path.join(workDir, "captures");

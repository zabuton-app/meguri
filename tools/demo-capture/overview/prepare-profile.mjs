// Scans the sample library into the main PC's profile, and gives it the tags,
// ratings and favorites a library in use would have.
/* global window -- used inside page.evaluate() */
import fs from "node:fs";
import path from "node:path";
import { waitReady, sleep } from "../lib.mjs";
import {
  VIDEOS,
  emptyProfile,
  launch,
  savePreparedProfile,
} from "./session.mjs";
import { libraryDir, mountDir } from "./paths.mjs";

// The library lists files in the order they were first scanned, and one scan
// of many folders finds them in any order. The edit points at cards in the
// first two rows, six a row, so the folders are added one at a time.
const FOLDERS = [
  "City",
  "Meadow",
  "Forest",
  "Photos",
  "Sky",
  "Snow",
  "Ocean",
  "Music",
];

const TAGS_BY_FOLDER = {
  Meadow: ["animals", "meadow"],
  Forest: ["forest"],
  Snow: ["snow"],
  City: ["city"],
  Sky: ["sky"],
  Ocean: ["ocean"],
  Photos: ["photo"],
};
// "coffee run" gets its "cozy" on camera.
const TAGS_BY_FILE = {
  "steam train": ["train"],
  "frozen pond": ["animals", "cozy"],
  "penguin friend": ["animals"],
  "forest gang": ["animals"],
  "cafe date": ["cozy"],
  "sunny morning": ["cozy"],
  lagoon: ["travel"],
  "cherry blossom": ["spring", "cozy"],
  "moray eel": ["animals"],
  "snowy range": ["mountains", "snow"],
  "mountain run": ["mountains"],
  "green valley": ["mountains"],
  "white village": ["travel"],
  "harbor city": ["travel", "city"],
  "calm bay": ["ocean", "travel"],
  headland: ["ocean"],
};
const RATINGS = {
  "coffee run": 5,
  "steam train": 4,
  "above the clouds": 5,
  "flying squirrel": 4,
  "penguin friend": 5,
  "golden jellyfish": 4,
  "white village": 5,
  "creek trail": 3,
  "butterfly meadow": 4,
};
const FAVORITES = [
  "coffee run",
  "penguin friend",
  "above the clouds",
  "white village",
];

/**
 * Puts a folder of the library where the app sees it, and returns how many
 * files it holds. Hard links, made through paths of one mount.
 */
function addFolder(folder) {
  const from = path.join(libraryDir, folder);
  const to = path.join(mountDir, folder);
  fs.mkdirSync(to, { recursive: true });
  const files = fs.readdirSync(from);
  for (const file of files) {
    fs.linkSync(path.join(from, file), path.join(to, file));
  }
  return files.length;
}

/** Scans, and waits until the library holds this many files. */
async function scanUntil(page, count) {
  for (let i = 0; i < 120; i++) {
    // Asked again now and then: a request that arrives while the scan before
    // it is still running can miss the new folder.
    if (i % 10 === 0) {
      await page.evaluate(() => window.api.invoke("scan_start", {}));
    }
    const found = await page.evaluate(async () => {
      const { items } = await window.api.invoke("files_search", { query: {} });
      return items.length;
    });
    if (found === count) return;
    await sleep(500);
  }
  throw new Error(`The scan did not find ${count} files.`);
}

for (const root of ["Videos", "Travel"]) {
  fs.rmSync(path.join(mountDir, root), { recursive: true, force: true });
}
addFolder("Travel");
let count = addFolder(`Videos/${FOLDERS[0]}`);
const { page, close } = await launch({
  profile: emptyProfile("studio"),
  root: VIDEOS,
  prefs: { petVisible: false, resumePlayback: false, playlistImageSeconds: 3 },
});
try {
  for (const folder of FOLDERS.slice(1)) {
    count += addFolder(`Videos/${folder}`);
    await scanUntil(page, count);
  }
  await sleep(4000);
  await waitReady(page);
  await page.evaluate(
    async ([byFolder, byFile, ratings, favorites]) => {
      const { items } = await window.api.invoke("files_search", { query: {} });
      for (const { id, workspaceId, relPath } of items) {
        const [folder, file] = relPath.split("/");
        const name = file.replace(/\.\w+$/, "");
        const target = { id, workspaceId };
        for (const tag of [
          ...(byFolder[folder] ?? []),
          ...(byFile[name] ?? []),
        ]) {
          await window.api.invoke("file_add_tag", { ...target, name: tag });
        }
        if (ratings[name]) {
          await window.api.invoke("file_set_rating", {
            ...target,
            rating: ratings[name],
          });
        }
        if (favorites.includes(name)) {
          await window.api.invoke("file_set_favorite", {
            ...target,
            favorite: true,
          });
        }
      }
    },
    [TAGS_BY_FOLDER, TAGS_BY_FILE, RATINGS, FAVORITES],
  );
  await page.reload();
  await waitReady(page);
} finally {
  await close();
}
savePreparedProfile();
console.log("profile ready");

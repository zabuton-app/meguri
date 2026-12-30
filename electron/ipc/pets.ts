import fs from "node:fs";
import { listPets, petRoots } from "../core/codexPets.js";
import { handle } from "../core/ipcHandler.js";
import { baseDataDir } from "../core/paths.js";
import { openDetached } from "./shell.js";

// The folders are not watched: the renderer lists them again when the window
// gets the focus back, which is when a pet has just been put there.
export function registerPetHandlers(): void {
  handle("pets_list", () => listPets(petRoots(baseDataDir())));
  handle("pets_open_folder", () => {
    const dir = petRoots(baseDataDir()).meguri;
    fs.mkdirSync(dir, { recursive: true });
    openDetached(dir);
  });
}

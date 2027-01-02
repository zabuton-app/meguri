/* global window -- used inside page.evaluate(), which runs in the app */
// Capture Home for the guide: the default arrangement (docs/assets/home.png),
// edit mode (home-edit.png), and one module in each of the views it can have
// (home-view-*.png).
import path from "node:path";
import {
  assetsDir,
  launchApp,
  resolveMediaRoot,
  screenshotTo,
  sleep,
  waitReady,
} from "./lib.mjs";

const WINDOW = { width: 1440, height: 1120 };
// What fetch-media.mjs embeds in the audio tracks.
const COVERS = ["photo-3.jpg", "photo-6.jpg", "photo-10.jpg"];
const VIEWS = ["wall", "carousel", "grid", "list", "list-medium", "list-large"];

const { page, close } = await launchApp({
  mediaRoot: resolveMediaRoot(),
  ...WINDOW,
});

/** Save Home's arrangement (null for the default) and open it afresh. */
async function openHome(layout) {
  await page.evaluate((l) => window.api.invoke("home_layout_set", l), layout);
  await page.reload();
  await page
    .locator('[data-slot="workspace-rail"]')
    .getByRole("button", { name: "Home", exact: true })
    .click();
  await page.locator('[data-slot="home-edit"]').waitFor();
  await sleep(2500); // let thumbnails settle
}

try {
  await waitReady(page);
  // Something for every module: files opened, left partway, rated, favorite
  // and in Watch Later. By name, so each run marks the same files.
  await page.evaluate(async (covers) => {
    const { invoke } = window.api;
    const prefs = JSON.parse(localStorage.getItem("meguri.prefs") || "{}");
    // The pet would sit on a module.
    localStorage.setItem(
      "meguri.prefs",
      JSON.stringify({ ...prefs, petVisible: false }),
    );
    const found = await invoke("files_search", {
      query: { sort: "name", sortDir: "asc" },
    });
    const items = [];
    for (const file of found.items) {
      // The photos the sample tracks have as covers: the same picture twice
      // looks like one file shown twice.
      if (covers.includes(file.relPath.split("/").pop()))
        await invoke("file_delete_from_index", {
          id: file.id,
          workspaceId: file.workspaceId,
        });
      else items.push(file);
    }
    for (const [i, { id, workspaceId, kind, duration }] of items.entries()) {
      await invoke("file_record_play", { id, workspaceId, via: "browser" });
      if (i % 2 === 0)
        await invoke("file_set_rating", {
          id,
          workspaceId,
          rating: 3 + (i % 3),
        });
      if (i % 3 === 0)
        await invoke("file_set_favorite", { id, workspaceId, favorite: true });
      if (i % 5 === 1)
        await invoke("collection_add_file", {
          collectionId: "watch-later",
          id,
          workspaceId,
        });
      if (kind !== "image" && duration)
        await invoke("file_save_position", {
          id,
          workspaceId,
          position: duration * (0.25 + (i % 4) * 0.15),
          duration,
          urgent: true,
        });
    }
  }, COVERS);

  await openHome(null);
  await screenshotTo(page, path.join(assetsDir, "home.png"), { width: 1200 });

  await page.locator('[data-slot="home-edit"]').click();
  await page.locator('[data-slot="home-edit-bar"]').waitFor();
  await sleep(800);
  await screenshotTo(page, path.join(assetsDir, "home-edit.png"), {
    width: 1200,
  });

  for (const view of VIEWS) {
    await openHome([
      { id: view, query: "opened", view, x: 0, y: 0, w: 2, h: 1 },
    ]);
    await screenshotTo(
      page.locator('[data-slot="home-module"]'),
      path.join(assetsDir, `home-view-${view}.png`),
      { width: 640 },
    );
  }
} finally {
  await close();
}

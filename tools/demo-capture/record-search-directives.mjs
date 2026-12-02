/* global window -- used inside page.evaluate(), which runs in the app */
// Record writing a search with directives in the command menu
// (docs/assets/search-directives.gif): `ext:` completed from the library's
// extensions, then `rating:` offered from a typed word and completed with
// conditions in words. The still (docs/assets/search-directives.png) is the
// menu offering the rating conditions.
import path from "node:path";
import {
  assetsDir,
  launchApp,
  resolveMediaRoot,
  screenshotTo,
  seedTags,
  sleep,
  startRecording,
  waitReady,
} from "./lib.mjs";

// Ratings for the sample library, by file name, so `rating:` has files to
// find. Files not in the sample library are skipped.
const RATINGS = {
  "bbb-10s.mp4": 5,
  "sintel-10s.mp4": 4,
  "jellyfish-10s.mp4": 3,
  "photo-7.jpg": 5,
  "photo-11.jpg": 4,
};

// A larger window than the default, recorded at its own size rather than
// scaled down to 800px, so the UI reads clearly in the GIF.
const WINDOW = { width: 1440, height: 900 };
const { page, close } = await launchApp({
  mediaRoot: resolveMediaRoot(),
  ...WINDOW,
});

const type = (text) => page.keyboard.type(text, { delay: 140 });

try {
  await waitReady(page);
  await page.evaluate(async (ratings) => {
    const { items } = await window.api.invoke("files_search", { query: {} });
    for (const { id, workspaceId, relPath } of items) {
      const rating = ratings[relPath.split("/").pop()];
      if (rating) {
        await window.api.invoke("file_set_rating", { id, workspaceId, rating });
      }
    }
    // The pet would walk across the menu.
    const key = "meguri.prefs";
    const prefs = JSON.parse(localStorage.getItem(key) || "{}");
    localStorage.setItem(key, JSON.stringify({ ...prefs, petVisible: false }));
  }, RATINGS);
  await seedTags(page);

  const rec = await startRecording(
    page,
    path.join(assetsDir, "search-directives.gif"),
    { width: WINDOW.width },
  );
  await sleep(1000);
  await page.getByRole("button", { name: "Search or run a command" }).click();
  await sleep(800);

  // ext: lists the library's extensions with their file counts.
  await type("ext:");
  await sleep(1500);
  await type("mp4");
  await sleep(900);
  await page.keyboard.press("Enter");
  await sleep(900);

  // A word that begins a directive offers it under "Search conditions".
  await type("ra");
  await sleep(1400);
  await page
    .getByRole("option", { name: /rating:/ })
    .first()
    .click();
  await sleep(1800);
  await screenshotTo(page, path.join(assetsDir, "search-directives.png"));
  await sleep(600);

  // The first condition, "4 stars and up", then the search itself.
  await page.keyboard.press("Enter");
  await sleep(1200);
  await page.keyboard.press("Enter");
  await sleep(4500);
  await rec.stop();
} finally {
  await close();
}

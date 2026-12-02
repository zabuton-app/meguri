/* global window -- used inside page.evaluate(), which runs in the app */
// Capture the filmstrip view: a still of the rows (docs/assets/filmstrip.png),
// then a recording (docs/assets/filmstrip.gif) that switches to it, scrolls
// down the videos' frames, the audio waveforms and the photos, and opens a
// video at one of its frames.
import path from "node:path";
import {
  assetsDir,
  launchApp,
  resolveMediaRoot,
  screenshotTo,
  seedTags,
  setSort,
  sleep,
  startRecording,
  waitReady,
} from "./lib.mjs";

// Scene bookmarks for the bar under the frames, by file name and second.
// Files not in the sample library are skipped.
const BOOKMARKS = {
  "bbb-10s.mp4": [2, 7],
  "sintel-10s.mp4": [4],
};

// A larger window than the default, recorded at its own size rather than
// scaled down to 800px, so the UI reads clearly in the GIF.
const WINDOW = { width: 1440, height: 900 };
const { page, close } = await launchApp({
  mediaRoot: resolveMediaRoot(),
  ...WINDOW,
});

try {
  await waitReady(page);
  await page.evaluate(async (bookmarks) => {
    const { items } = await window.api.invoke("files_search", { query: {} });
    for (const { id, workspaceId, relPath } of items) {
      for (const sec of bookmarks[relPath.split("/").pop()] ?? []) {
        await window.api.invoke("bookmark_add", { id, workspaceId, sec });
      }
    }
    // The pet would sit on the rows' details.
    const key = "meguri.prefs";
    const prefs = JSON.parse(localStorage.getItem(key) || "{}");
    localStorage.setItem(key, JSON.stringify({ ...prefs, petVisible: false }));
  }, BOOKMARKS);
  await seedTags(page);
  await setSort(page, "Name");

  const filmstrip = page.getByRole("button", { name: "Filmstrip view" });
  await filmstrip.click();
  await sleep(4000); // let the frames load
  await screenshotTo(page, path.join(assetsDir, "filmstrip.png"));

  // Record from the grid, so the switch is part of the story.
  await page.getByRole("button", { name: "Grid view" }).click();
  await sleep(1500);
  const rec = await startRecording(
    page,
    path.join(assetsDir, "filmstrip.gif"),
    {
      width: WINDOW.width,
    },
  );
  await sleep(800);
  await filmstrip.click();
  await sleep(2500);

  // Scroll down past the waveforms to the photos, and back up.
  await page.mouse.move(700, 450);
  for (const dy of [120, -120]) {
    for (let i = 0; i < 9; i += 1) {
      await page.mouse.wheel(0, dy);
      await sleep(120);
    }
    await sleep(1200);
  }

  // A frame opens the video at its time and plays.
  const frame = page
    .getByRole("link", { name: /^Play from (0:)?0:05$/ })
    .first();
  const box = await frame.boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {
      steps: 15,
    });
  }
  await sleep(700);
  await frame.click();
  await sleep(2000);
  await rec.stop();
} finally {
  await close();
}

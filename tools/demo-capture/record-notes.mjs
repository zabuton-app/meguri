/* global window -- used inside page.evaluate(), which runs in the app */
// Record starting a file's note from the note template
// (docs/assets/notes.gif): "Add a note" in the detail view puts the template
// in, and the note is filled in under its headings. The still
// (docs/assets/note.png) is the finished note as the detail view shows it.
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

// The template set in Settings › Library, in the Markdown notes store. Each
// empty bullet is a line to fill in; a new note starts on the first.
const TEMPLATE = [
  "### Source",
  "",
  "-",
  "",
  "### Licence",
  "",
  "-",
  "",
  "### Used in",
  "",
  "-",
  "",
].join("\n");

// A photo the sample library always has.
const FILE = "photo-7.jpg";

// A larger window than the default, recorded at its own size rather than
// scaled down to 800px, so the UI reads clearly in the GIF.
const WINDOW = { width: 1440, height: 900 };
const { page, close } = await launchApp({
  mediaRoot: resolveMediaRoot(),
  ...WINDOW,
});

const type = (text) => page.keyboard.type(text, { delay: 45 });

try {
  await waitReady(page);
  await page.evaluate(async (template) => {
    await window.api.invoke("note_template_set", { template });
    // The pet would sit on the detail view's side panel.
    const key = "meguri.prefs";
    const prefs = JSON.parse(localStorage.getItem(key) || "{}");
    localStorage.setItem(key, JSON.stringify({ ...prefs, petVisible: false }));
  }, TEMPLATE);
  await seedTags(page);

  await page
    .getByRole("link", { name: new RegExp(FILE) })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ timeout: 30_000 });
  await sleep(2000);

  const rec = await startRecording(page, path.join(assetsDir, "notes.gif"), {
    width: WINDOW.width,
  });
  await sleep(1000);
  const add = dialog.getByRole("button", { name: /^Add a note/ });
  await add.scrollIntoViewIfNeeded();
  await sleep(600);
  await add.click();
  await sleep(1500);

  await type("https://picsum.photos");
  await sleep(400);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await type("Unsplash Licence, free to use");
  await sleep(400);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await type("Autumn trip slideshow");
  await page.keyboard.press("Enter");
  await type("Blog header, November");
  await sleep(1500);
  await page.keyboard.press("Escape"); // finish editing; the detail stays
  await sleep(2500);
  await rec.stop();

  await screenshotTo(page, path.join(assetsDir, "note.png"));
} finally {
  await close();
}

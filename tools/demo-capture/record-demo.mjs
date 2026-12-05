// Record the README overview GIF (docs/assets/demo.gif): one turn of the
// rediscovery loop. Point at a folder (the grid), wander (Discovery), keep
// what you found (favorite, rating, a tag), and come back to it (the
// favorites filter).
import path from "node:path";
import {
  assetsDir,
  launchApp,
  resolveMediaRoot,
  setTheme,
  sleep,
  startRecording,
  waitReady,
} from "./lib.mjs";

// The README's hero GIF uses a light theme; the app default is dark.
const THEME = "gruvbox-light";
const TAG = "rediscovered";

// The card on screen: the carousel keeps every card in the DOM, and the
// header's "3 / 20" says which one is showing.
async function activeSlide(dialog) {
  const progress = await dialog
    .getByText(/^\d+ \/ \d+$/)
    .first()
    .innerText();
  return dialog
    .locator('[aria-roledescription="slide"]')
    .nth(parseInt(progress, 10) - 1);
}

const { page, close } = await launchApp({ mediaRoot: resolveMediaRoot() });

try {
  await waitReady(page);
  await setTheme(page, THEME);
  const rec = await startRecording(page, path.join(assetsDir, "demo.gif"));
  await sleep(1200);

  // 1) Point: the folder is already a library
  await page
    .locator("main")
    .first()
    .hover()
    .catch(() => {});
  for (let i = 0; i < 5; i += 1) {
    await page.mouse.wheel(0, 120);
    await sleep(200);
  }
  await sleep(300);
  for (let i = 0; i < 5; i += 1) {
    await page.mouse.wheel(0, -120);
    await sleep(150);
  }
  await sleep(500);

  // 2) Wander: Discovery deals a few picks, each with why it was picked
  await page.getByRole("link", { name: "Discovery" }).click();
  const discovery = page.getByRole("dialog");
  await discovery
    .getByText("Discovery", { exact: true })
    .waitFor({ timeout: 30_000 });
  await sleep(2200);
  await page.keyboard.press("ArrowRight");
  await sleep(1600);
  // Stop on a video or a photo: an audio card shows only a note icon.
  let slide = await activeSlide(discovery);
  for (let i = 0; i < 8; i += 1) {
    if (/\.(mp4|jpg)\b/.test(await slide.innerText())) break;
    await page.keyboard.press("ArrowRight");
    await sleep(1600);
    slide = await activeSlide(discovery);
  }
  await sleep(800);

  // 3) Remember: keep the pick — a heart, five stars, then a tag
  await slide.getByRole("button", { name: "Add to favorites" }).click();
  await sleep(700);
  await slide.getByRole("button", { name: "5 stars" }).click();
  await sleep(900);
  await slide.getByRole("link", { name: "Open" }).click();
  await page.waitForURL(/#\/file\//);
  const detail = page.getByRole("dialog").last();
  await sleep(1800);
  const tagInput = detail.getByPlaceholder("Add a tag and press Enter");
  await tagInput.click();
  await tagInput.pressSequentially(TAG, { delay: 90 });
  await tagInput.press("Enter");
  await sleep(1800);

  // Back out of the detail view and Discovery to the library
  await page.keyboard.press("Escape");
  await sleep(900);
  await page.keyboard.press("Escape");
  await sleep(900);

  // 4) Come back around: the favorites filter brings it up again
  await page.getByRole("button", { name: "Show favorites only" }).click();
  await sleep(2500);
  await page.getByRole("button", { name: "Show favorites only" }).click();
  await sleep(800);

  await rec.stop();
} finally {
  await close();
}

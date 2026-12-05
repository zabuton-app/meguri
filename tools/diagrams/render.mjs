/* global document -- used inside page.waitForFunction() and page.evaluate(), which run in the page */
// Render each diagram in this folder (name.html) to docs/assets/name.png.
// The pages load rough.js and the Virgil font from unpkg at pinned versions,
// so rendering needs a network connection but no extra npm install.
//
//   node tools/diagrams/render.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
const assets = path.resolve(here, "../../docs/assets");

const browser = await chromium.launch();
try {
  for (const file of fs.readdirSync(here).filter((f) => f.endsWith(".html"))) {
    const page = await browser.newPage({ deviceScaleFactor: 2 });
    await page.goto(`file://${path.join(here, file)}`);
    // The SVG is drawn by a script once rough.js loads; wait for the font too,
    // or the text is measured and painted in the fallback.
    await page.waitForFunction(
      () => document.querySelector("svg")?.childElementCount > 0,
    );
    await page.evaluate(() => document.fonts.ready);
    const out = path.join(assets, file.replace(/\.html$/, ".png"));
    await page.locator("svg").screenshot({ path: out });
    await page.close();
    console.log(path.relative(process.cwd(), out));
  }
} finally {
  await browser.close();
}

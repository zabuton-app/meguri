// Capture CSS themes laid out as in zabuton-app/meguri-themes: a folder per
// theme, <dir>/<name>/<name>.css, whose screenshots go next to it as
// dark.png and light.png. Pass the folder that holds the theme folders, and
// optionally the names of the themes to capture (all of them otherwise):
//
//   node tools/demo-capture/shoot-css-themes.mjs ../meguri-themes/themes/official fuji
//
// A CSS theme picks its variant by the built-in theme's appearance
// (html[data-appearance]), so the built-in theme underneath is switched
// between a dark and a light one.
import fs from "node:fs";
import path from "node:path";
import {
  launchApp,
  resolveMediaRoot,
  screenshotTo,
  selectCssTheme,
  setTheme,
  waitReady,
} from "./lib.mjs";

const VARIANTS = { dark: "solarized-dark", light: "solarized-light" };

const [dirArg, ...names] = process.argv.slice(2);
if (!dirArg) {
  console.error(
    "usage: node tools/demo-capture/shoot-css-themes.mjs <themes dir> [name...]",
  );
  process.exit(1);
}
const dir = path.resolve(dirArg);
const themes =
  names.length > 0
    ? names
    : fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name);
const cssOf = (name) => path.join(dir, name, `${name}.css`);
for (const name of themes) {
  if (!fs.existsSync(cssOf(name))) {
    console.error(`not found: ${cssOf(name)}`);
    process.exit(1);
  }
}

const { page, close } = await launchApp({
  mediaRoot: resolveMediaRoot(),
  themeFiles: themes.map(cssOf),
});

try {
  await waitReady(page);
  for (const name of themes) {
    await selectCssTheme(page, `${name}.css`);
    for (const [variant, base] of Object.entries(VARIANTS)) {
      await setTheme(page, base);
      await screenshotTo(page, path.join(dir, name, `${variant}.png`));
    }
  }
} finally {
  await close();
}

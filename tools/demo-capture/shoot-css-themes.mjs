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
//
// The app is shown with three files only: over a full grid, a theme's
// background (a scene, falling snow) would hardly show.
import fs from "node:fs";
import os from "node:os";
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

// A photo, a video and a track from the demo media, one card of each kind.
const SHOWN = [
  "Nature/photo-11.jpg",
  "Animation/bbb-10s.mp4",
  "Music/Quiet Garden.mp3",
];

/** Every file under `dir`, as paths relative to it, in a stable order. */
function filesUnder(dir) {
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !e.name.startsWith("."))
    .map((e) => path.relative(dir, path.join(e.parentPath, e.name)))
    .sort();
}

/**
 * A throwaway folder holding copies of three files of `root`: SHOWN, or with
 * media of one's own that lacks them, the first three files. Copies, since
 * the scanner skips symlinks.
 */
function fewFiles(root) {
  const picked = SHOWN.every((f) => fs.existsSync(path.join(root, f)))
    ? SHOWN
    : filesUnder(root).slice(0, SHOWN.length);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-theme-shots-"));
  for (const file of picked) {
    fs.copyFileSync(path.join(root, file), path.join(out, path.basename(file)));
  }
  return out;
}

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

const mediaRoot = fewFiles(resolveMediaRoot());
const { page, close } = await launchApp({
  mediaRoot,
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
  fs.rmSync(mediaRoot, { recursive: true, force: true });
}

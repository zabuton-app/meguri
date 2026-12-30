// Scene 5: three built-in themes, then CSS themes from meguri-themes.
import fs from "node:fs";
import path from "node:path";
import { sleep } from "../lib.mjs";
import { themesDir } from "./paths.mjs";
import { VIDEOS, launch, preparedProfile, record, scene } from "./session.mjs";

const BUILT_IN = ["Gruvbox", "Catppuccin", "Nord"];
const CSS_THEMES = ["Sky", "Fuji", "Candy", "Rainbow"];

const profile = preparedProfile();
fs.cpSync(themesDir, path.join(profile, "themes"), { recursive: true });
const { page, close } = await launch({
  profile,
  root: VIDEOS,
  prefs: { petVisible: false, resumePlayback: false },
});
const settings = page.getByRole("dialog");

try {
  await scene("themes", page, async () => {
    const r = await record(page, "themes");
    await r.move(500, 420, 100);
    await sleep(900);
    for (const theme of [...BUILT_IN, ...CSS_THEMES]) {
      const isCss = CSS_THEMES.includes(theme);
      r.mark("open", theme);
      await r.click(page.getByTitle("Settings", { exact: true }));
      await sleep(600);
      await r.move(640, 480, 250);
      await r.wheel(isCss ? 520 : 330, 450);
      await sleep(250);
      await r.click(
        settings.getByRole("button", {
          name: isCss
            ? new RegExp(`^CSS\\s*${theme}$`)
            : new RegExp(`^${theme}$`),
        }),
      );
      r.mark("picked", theme);
      await sleep(900);
      await page.keyboard.press("Escape");
      r.mark("closed", theme);
      await sleep(2300);
    }
    await r.stop();
  });
} finally {
  await close();
}

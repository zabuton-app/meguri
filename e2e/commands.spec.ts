import { _electron, expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  ffmpegPath as ffmpeg,
  ffprobePath as ffprobe,
} from "@zabuton-app/ffmpeg-binaries";
import { electronLaunchOptions } from "../scripts/electron-launch.cjs";
import {
  profileArg,
  skipFirstLaunchTour,
  waitForIdle,
} from "./fixtures/helpers";

// A built-in command run from the file menu (#744): the new file lands next to
// the original, which stays as it was.
test("converts a clip's audio to PCM from the file menu", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-commands-e2e-"));
  const media = path.join(tmp, "media");
  fs.mkdirSync(media);
  const clip = path.join(media, "phone clip.mp4");
  execFileSync(ffmpeg!, [
    "-v",
    "error",
    "-nostdin",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=320x180:rate=24:duration=2",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=2",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    clip,
  ]);
  const original = fs.readFileSync(clip);
  const app = await _electron.launch(
    electronLaunchOptions({
      args: [profileArg(path.join(tmp, "profile"))],
      env: { MEGURI_DISABLE_TRAY: "1", MEGURI_ROOT: media },
    }),
  );
  try {
    const page = await app.firstWindow();
    await skipFirstLaunchTour(page);
    await waitForIdle(page);
    const card = page
      .getByTestId("media-card")
      .filter({ hasText: "phone clip" });
    await card.click({ button: "right" });
    await page.getByTestId("file-menu-run").click();
    await page
      .getByRole("menuitem", { name: "Convert audio to PCM (MOV)" })
      .click();
    // The confirmation names where the new file goes before anything runs.
    const confirm = page.getByRole("alertdialog");
    await expect(confirm.getByTestId("command-preview")).toContainText(
      "phone clip.mov",
    );
    await confirm.getByRole("button", { name: "Run" }).click();

    const status = page.getByTestId("command-jobs-status");
    await expect(status).toHaveText("Commands");
    const output = path.join(media, "phone clip.mov");
    expect(fs.existsSync(output)).toBe(true);
    expect(fs.readFileSync(clip)).toEqual(original);
    const audio = execFileSync(ffprobe!, [
      "-v",
      "error",
      "-select_streams",
      "a:0",
      "-show_entries",
      "stream=codec_name",
      "-of",
      "csv=p=0",
      output,
    ])
      .toString()
      .trim();
    expect(audio).toBe("pcm_s16le");
    // No temporary file left behind.
    expect(fs.readdirSync(media).sort()).toEqual([
      "phone clip.mov",
      "phone clip.mp4",
    ]);

    await status.click();
    const done = page.locator('li[data-state="done"]');
    await expect(done).toContainText("phone clip.mp4");
    await expect(
      done.getByRole("button", { name: "Show in folder" }),
    ).toBeVisible();
  } finally {
    await app.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

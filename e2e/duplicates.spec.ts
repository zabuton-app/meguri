import { _electron } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { electronLaunchOptions } from "../scripts/electron-launch.cjs";
import { codexHome, expect, test } from "./fixtures/app";
import {
  fileCard,
  profileArg,
  skipFirstLaunchTour,
  waitForIdle,
  waitForIndexedMedia,
} from "./fixtures/helpers";

test("filters duplicate groups and shows just the copies in the library", async ({
  userDataDir,
}) => {
  const root = path.join(userDataDir, "media");
  fs.mkdirSync(root);
  const image = fs.readFileSync("e2e/fixtures/media/test.png");
  fs.writeFileSync(path.join(root, "original.png"), image);
  fs.writeFileSync(path.join(root, "copy.png"), image);
  // A different hash, even though the same image is displayed.
  fs.writeFileSync(
    path.join(root, "other.png"),
    Buffer.concat([image, Buffer.from("other")]),
  );

  const app = await _electron.launch(
    electronLaunchOptions({
      // Pass this at launch so the test never prompts for the macOS keychain.
      args: ["--use-mock-keychain", profileArg(userDataDir)],
      env: {
        MEGURI_DISABLE_TRAY: "1",
        MEGURI_ROOT: root,
        CODEX_HOME: codexHome(userDataDir),
      },
    }),
  );
  try {
    const page = await app.firstWindow();
    await skipFirstLaunchTour(page);
    await waitForIndexedMedia(page, "other.png");
    await waitForIdle(page);

    await page.getByRole("link", { name: "Duplicate Files" }).click();
    const dialog = page.getByRole("dialog", { name: "Duplicate Files" });
    await expect(dialog.getByText("1 group", { exact: true })).toBeVisible();
    const details = dialog.getByRole("region", { name: "Group details" });
    await expect(details.getByTitle("original.png")).toBeVisible();
    await expect(details.getByTitle("copy.png")).toBeVisible();
    await expect(details.getByTitle("other.png")).toHaveCount(0);

    await dialog.getByRole("searchbox").fill("no-such-file");
    await expect(dialog.getByText("No groups match the filter.")).toBeVisible();
    await dialog.getByRole("button", { name: "Clear all filters" }).click();
    await expect(details.getByTitle("original.png")).toBeVisible();

    await dialog.getByRole("button", { name: "Show in the list" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId("media-card")).toHaveCount(2);
    await expect(fileCard(page, "original.png")).toBeVisible();
    await expect(fileCard(page, "copy.png")).toBeVisible();
  } finally {
    await app.close();
  }
});

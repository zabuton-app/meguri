import { _electron, test, expect } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { electronLaunchOptions } from "../scripts/electron-launch.cjs";
import { profileArg, skipFirstLaunchTour } from "./fixtures/helpers";

// A list of several files needs more than the shared fixture's single one, so
// this spec launches its own instance over a temporary media root.
const fixtureImage = path.join(process.cwd(), "e2e/fixtures/media/test.png");

test("the keyboard keeps the row in view in a list taller than the window", async () => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-e2e-"));
  const mediaRoot = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-media-"));
  // Home shows files of the same content once, so each gets a byte of its own.
  const image = fs.readFileSync(fixtureImage);
  for (let i = 1; i <= 12; i++)
    fs.writeFileSync(
      path.join(mediaRoot, `photo-${i}.png`),
      Buffer.concat([image, Buffer.from([i])]),
    );

  const app = await _electron.launch(
    electronLaunchOptions({
      args: [profileArg(userDataDir)],
      env: { MEGURI_DISABLE_TRAY: "1", MEGURI_ROOT: mediaRoot },
    }),
  );

  try {
    const page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    await skipFirstLaunchTour(page);
    await expect(page.getByTestId("media-card")).toHaveCount(12, {
      timeout: 60_000,
    });
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(1000, 480),
    );
    await expect
      .poll(() => page.evaluate(() => window.innerHeight))
      .toBeLessThanOrEqual(480);

    await page.evaluate(() => {
      const { api } = window as unknown as {
        api: { invoke: (channel: string, input: unknown) => Promise<unknown> };
      };
      return api.invoke("home_layout_set", [
        { id: "a", query: "added", view: "list", x: 0, y: 0, w: 1, h: 3 },
      ]);
    });
    await page
      .locator('[data-slot="workspace-rail"]')
      .getByRole("button", { name: "Home", exact: true })
      .click();
    const rows = page.locator('[data-slot="media-row"]');
    await expect(rows).toHaveCount(12);

    await rows.first().getByRole("link").focus();
    for (let i = 0; i < 11; i++) await page.keyboard.press("ArrowDown");
    await expect(rows.last().getByRole("link")).toBeFocused();
    await expect(rows.last()).toBeInViewport({ ratio: 1 });
    for (let i = 0; i < 11; i++) await page.keyboard.press("ArrowUp");
    await expect(rows.first().getByRole("link")).toBeFocused();
    await expect(rows.first()).toBeInViewport({ ratio: 1 });
  } finally {
    await app.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
    fs.rmSync(mediaRoot, { recursive: true, force: true });
  }
});

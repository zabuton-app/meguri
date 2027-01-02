import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures/app";
import {
  closeTopDialog,
  FIXTURE_FILE,
  fileCard,
  openFileDetail,
  openSettings,
} from "./fixtures/helpers";

const railButton = (page: Page, name: string) =>
  page
    .locator('[data-slot="workspace-rail"]')
    .getByRole("button", { name, exact: true });
const homeModule = (page: Page, name: string) =>
  page.getByRole("region", { name });

test.describe("Home workspace", () => {
  test("opens a file and comes back, and leads to All", async ({ ready }) => {
    // Recently opened holds nothing until something has been opened.
    await openFileDetail(ready);
    await closeTopDialog(ready);

    await railButton(ready, "Home").click();
    for (const name of [
      "Suggestions",
      "Continue watching",
      "Favorites",
      "Recently opened",
    ])
      await expect(homeModule(ready, name)).toBeVisible();

    await homeModule(ready, "Recently opened")
      .getByRole("link", { name: FIXTURE_FILE })
      .click();
    await expect(ready.getByRole("dialog")).toBeVisible();
    await closeTopDialog(ready);
    await expect(homeModule(ready, "Suggestions")).toBeVisible();

    await homeModule(ready, "Favorites")
      .getByRole("button", { name: "See all" })
      .click();
    await expect(railButton(ready, "All")).toHaveClass(/bg-primary/);
    await expect(homeModule(ready, "Suggestions")).toHaveCount(0);
  });

  test("turning it off while on it opens All", async ({ ready }) => {
    await railButton(ready, "Home").click();
    await expect(homeModule(ready, "Suggestions")).toBeVisible();
    const dialog = await openSettings(ready);
    await dialog.getByRole("switch", { name: "Show Home" }).click();
    await closeTopDialog(ready);
    await expect(railButton(ready, "Home")).toHaveCount(0);
    await expect(railButton(ready, "All")).toHaveClass(/bg-primary/);
    await expect(fileCard(ready)).toBeVisible();
  });

  test.describe("arranging it", () => {
    /** Where a module is on Home, however far that is scrolled. */
    const box = async (page: Page, name: string) => {
      const b = (await homeModule(page, name).boundingBox())!;
      const home = (await page
        .locator('[data-slot="home-view"]')
        .boundingBox())!;
      return [b.x - home.x, b.y - home.y, b.width, b.height].map(Math.round);
    };
    const handle = (page: Page, name: string) =>
      homeModule(page, name).locator('[data-slot="home-module-handle"]');
    /** By the grip, at the left end of the header. */
    const drag = async (
      page: Page,
      from: { x: number; y: number },
      to: { x: number; y: number },
    ) => {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + 10, from.y, { steps: 3 });
      await page.mouse.move(to.x, to.y, { steps: 15 });
      await page.mouse.up();
    };
    const center = (b: {
      x: number;
      y: number;
      width: number;
      height: number;
    }) => ({
      x: b.x + b.width / 2,
      y: b.y + b.height / 2,
    });

    test.beforeEach(async ({ app, ready }) => {
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].setContentSize(1400, 1000),
      );
      await railButton(ready, "Home").click();
      await expect(homeModule(ready, "Suggestions")).toBeVisible();
    });

    test("a small module drops into the space beside a narrowed one, and stays", async ({
      ready,
    }) => {
      await ready.getByRole("button", { name: "Edit Home" }).click();

      // Narrow Suggestions by a column, from its right edge.
      const [, y, width] = await box(ready, "Suggestions");
      const edge = ready.locator(
        '.react-grid-item:has([aria-labelledby]) [data-axis="e"]',
      );
      const from = center((await edge.first().boundingBox())!);
      await drag(ready, from, { x: from.x - width / 4, y: from.y });
      await expect
        .poll(async () => (await box(ready, "Suggestions"))[2])
        .toBeLessThan(width * 0.8);

      // A new module takes the free place by itself: send it to the bottom.
      await ready.getByRole("button", { name: "Add", exact: true }).click();
      await ready.getByRole("menuitem", { name: "Recently added" }).click();
      const added = homeModule(ready, "Recently added");
      await expect(added).toBeVisible();
      const down = ready.getByRole("menuitem", { name: "Move down" });
      for (let i = 0; i < 6; i++) {
        await ready
          .getByRole("button", { name: "Move or resize Recently added" })
          .click();
        if ((await down.getAttribute("aria-disabled")) === "true") break;
        await down.click();
      }
      await ready.keyboard.press("Escape");
      await expect
        .poll(async () => (await box(ready, "Recently added"))[1])
        .toBeGreaterThan(y + 400);

      // Back up into the free column, by its header.
      await handle(ready, "Recently added").scrollIntoViewIfNeeded();
      const grip = (await handle(ready, "Recently added").boundingBox())!;
      const wide = (await homeModule(ready, "Suggestions").boundingBox())!;
      await drag(
        ready,
        { x: grip.x + 8, y: grip.y + grip.height / 2 },
        { x: wide.x + wide.width + 20, y: wide.y + 20 },
      );
      await expect
        .poll(async () => {
          const [s, a] = [
            await box(ready, "Suggestions"),
            await box(ready, "Recently added"),
          ];
          return a[1] === s[1] && a[0] >= s[0] + s[2];
        })
        .toBe(true);

      await ready.getByRole("button", { name: "Done" }).click();
      const names = ["Suggestions", "Recently added", "Favorites"];
      const places = async () =>
        Promise.all(names.map((name) => box(ready, name)));
      const before = await places();
      await ready.reload();
      await expect(homeModule(ready, "Recently added")).toBeVisible();
      await expect.poll(places).toEqual(before);
    });

    test("nothing moves outside edit mode", async ({ ready }) => {
      const before = await box(ready, "Favorites");
      const title = homeModule(ready, "Favorites").getByRole("heading");
      const from = center((await title.boundingBox())!);
      await drag(ready, from, { x: from.x - 600, y: from.y + 200 });
      await expect(ready.locator('[data-slot="home-columns"]')).toHaveCount(0);
      expect(await box(ready, "Favorites")).toEqual(before);
      await expect(
        ready.locator('[data-slot="home-resize-handle"]'),
      ).toHaveCount(0);
    });
  });
});

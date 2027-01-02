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
});

import { test, expect } from "./fixtures/app";
import {
  openDiscover,
  openSettingsTab,
  searchTrigger,
  waitForIndexedMedia,
} from "./fixtures/helpers";
import { compareVersions } from "../shared/version";
import { HELP_TOURS, tourSelector } from "../src/tour/tours";

test.describe("Tour", () => {
  test("runs on first launch, can be skipped and does not come back", async ({
    firstLaunchWindow: page,
  }) => {
    const bubble = page.getByRole("dialog", { name: "Choose your language" });
    await expect(bubble).toBeVisible({ timeout: 30_000 });
    // The pet is out by default, so it does the talking.
    await expect(page.locator("[data-pet] [data-tour-bubble]")).toBeVisible();

    await page.getByRole("button", { name: "Next" }).click();
    await expect(
      page.getByRole("dialog", { name: "Welcome to Meguri" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Next" }).click();
    await expect(
      page.getByRole("dialog", { name: "Add a folder" }),
    ).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByRole("dialog", { name: "Collections" }),
    ).toBeVisible();
    await page.keyboard.press("ArrowLeft");
    await expect(
      page.getByRole("dialog", { name: "Add a folder" }),
    ).toBeVisible();

    // On the pet's own step the pet is the highlighted target; the bubble it
    // draws must still take clicks.
    const petStep = page.getByRole("dialog", { name: "Your pet" });
    for (let i = 0; i < 8 && !(await petStep.isVisible()); i++) {
      await page.keyboard.press("ArrowRight");
    }
    await expect(petStep).toBeVisible();
    await page.getByRole("button", { name: "Back" }).click();
    await expect(petStep).toBeHidden();

    await page.keyboard.press("Escape");
    await expect(page.locator("[data-tour-bubble]")).toHaveCount(0);
    await expect(page.locator(".driver-overlay")).toHaveCount(0);

    // Recorded as seen; and after a reload the tour does not start again.
    expect(
      await page.evaluate(() => localStorage.getItem("meguri.tours")),
    ).toContain("first-launch");
    await page.reload();
    await waitForIndexedMedia(page);
    await page.waitForTimeout(1500);
    await expect(page.locator("[data-tour-bubble]")).toHaveCount(0);
  });

  test("goes on in the language chosen first, and keeps it", async ({
    firstLaunchWindow: page,
  }) => {
    await expect(
      page.getByRole("dialog", { name: "Choose your language" }),
    ).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "日本語" }).click();
    await page.getByRole("button", { name: "次へ" }).click();
    await expect(
      page.getByRole("dialog", { name: "Meguriへようこそ" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    await page.reload();
    await waitForIndexedMedia(page);
    await expect(page.locator("html")).toHaveAttribute("lang", "ja");
    await expect(searchTrigger(page)).toContainText("ファイル名・タグを検索");
  });

  test("can be replayed from settings", async ({ ready }) => {
    const dialog = await openSettingsTab(ready, "App");
    await dialog.getByRole("button", { name: "Replay" }).click();
    await expect(
      ready.getByRole("dialog", { name: "Choose your language" }),
    ).toBeVisible();
    await ready.getByRole("button", { name: "Skip" }).click();
    await expect(ready.locator("[data-tour-bubble]")).toHaveCount(0);
  });

  test("a screen's own button plays its tour over the screen", async ({
    ready,
  }) => {
    const discover = await openDiscover(ready);
    await ready.getByRole("button", { name: "How to use this screen" }).click();
    await expect(
      ready.getByRole("dialog", { name: "Find something to watch" }),
    ).toBeVisible();
    // A click that lands shows the pet is above the screen's modal.
    const bubble = ready.locator("[data-pet] [data-tour-bubble]");
    await bubble.getByRole("button", { name: "Next" }).click();
    await expect(
      ready.getByRole("dialog", { name: "Choose the order" }),
    ).toBeVisible();

    // Esc ends the tour only.
    await ready.keyboard.press("Escape");
    await expect(bubble).toHaveCount(0);
    await expect(discover).toBeVisible();
  });

  test("the help list scrolls under its title in a small window", async ({
    app,
    ready,
  }) => {
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(640, 480),
    );
    await ready.getByRole("button", { name: "Help" }).click();
    const help = ready.getByRole("dialog", { name: "Help" });
    const last = help.locator("[data-tour-id]").last();
    await expect(last).not.toBeInViewport();
    await help.locator("[data-tour-id]").first().hover();
    await ready.mouse.wheel(0, 2000);
    await expect(last).toBeInViewport({ ratio: 1 });
    await expect(help.getByRole("heading", { name: "Help" })).toBeInViewport({
      ratio: 1,
    });
  });

  test("replayed from settings on Home, it opens a list first", async ({
    ready,
  }) => {
    await ready
      .locator('[data-slot="workspace-rail"]')
      .getByRole("button", { name: "Home", exact: true })
      .click();
    await expect(ready.locator('[data-slot="home-view"]')).toBeVisible();
    const dialog = await openSettingsTab(ready, "App");
    await dialog.getByRole("button", { name: "Replay" }).click();
    await expect(
      ready.getByRole("dialog", { name: "Choose your language" }),
    ).toBeVisible();
    await expect(ready.locator('[data-slot="home-view"]')).toHaveCount(0);
    await expect(
      ready.locator(tourSelector("view-mode")).first(),
    ).toBeVisible();
  });

  // Covers every tour in the list, so a new one needs no test of its own.
  for (const tour of HELP_TOURS) {
    test(`the help list plays "${tour.id}" to the end`, async ({
      app,
      ready,
    }) => {
      const version = await app.evaluate(({ app }) => app.getVersion());
      const { from, until } = tour.versions ?? {};
      test.skip(
        (!!from && compareVersions(version, from) < 0) ||
          (!!until && compareVersions(version, until) >= 0),
        `not for version ${version}`,
      );

      await ready.getByRole("button", { name: "Help" }).click();
      await ready.locator(`[data-tour-id="${tour.id}"]`).click();
      const bubble = ready.locator("[data-pet] [data-tour-bubble]");
      for (const [i, step] of tour.steps.entries()) {
        const at = `step ${i + 1} of "${tour.id}"`;
        await expect(bubble, at).toContainText(
          `${i + 1} / ${tour.steps.length}`,
        );
        await expect(bubble, at).toBeInViewport({ ratio: 1 });
        if (step.target) {
          await expect(
            ready.locator(tourSelector(step.target)),
            `${at}: an element with data-tour="${step.target}"`,
          ).toBeVisible();
        }
        await ready.keyboard.press("ArrowRight");
      }
      await expect(bubble).toHaveCount(0);
    });
  }
});

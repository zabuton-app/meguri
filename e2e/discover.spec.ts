import { test, expect } from "./fixtures/app";
import {
  closeTopDialog,
  openDiscover,
  expectStarRating,
  FIXTURE_FILE,
} from "./fixtures/helpers";

test.describe("Discover", () => {
  test("opens from FAB and shows fixture media", async ({ ready }) => {
    const dialog = await openDiscover(ready);
    await expect(dialog.getByText(FIXTURE_FILE)).toBeVisible({
      timeout: 30_000,
    });
    await expect(dialog.getByText("1 / 1")).toBeVisible();
  });

  test("toggles favorite on discover card", async ({ ready }) => {
    const dialog = await openDiscover(ready);
    await expect(dialog.getByText(FIXTURE_FILE)).toBeVisible({
      timeout: 30_000,
    });
    await dialog.getByRole("button", { name: "Add to favorites" }).click();
    await expect(
      dialog.getByRole("button", { name: "Remove from favorites" }),
    ).toBeVisible();
  });

  test("sets rating on discover card", async ({ ready }) => {
    const dialog = await openDiscover(ready);
    await expect(dialog.getByText(FIXTURE_FILE)).toBeVisible({
      timeout: 30_000,
    });
    await dialog.getByRole("button", { name: "2 stars" }).click();
    await expectStarRating(dialog, 2);
  });

  test("opens detail from discover and returns on close", async ({ ready }) => {
    const dialog = await openDiscover(ready);
    await expect(dialog.getByText(FIXTURE_FILE)).toBeVisible({
      timeout: 30_000,
    });
    await dialog.getByRole("link", { name: "Open" }).click();
    // The Discover card titles the file too (an h2), so a bare heading match
    // passes while Discover is still on screen and the Escape below closes
    // Discover instead. Only the detail view titles it with an h1, so wait for
    // the detail route and then for that h1 to be rendered.
    await expect(ready).toHaveURL(/#\/file\//);
    await expect(
      ready
        .getByRole("dialog")
        .getByRole("heading", { level: 1, name: FIXTURE_FILE }),
    ).toBeVisible();
    await ready.keyboard.press("Escape");
    await expect(
      ready.getByRole("dialog").getByText("Discovery", { exact: true }),
    ).toBeVisible();
  });

  test("clicking a disabled arrow does not open the detail", async ({
    ready,
  }) => {
    const dialog = await openDiscover(ready);
    await expect(dialog.getByText(FIXTURE_FILE)).toBeVisible({
      timeout: 30_000,
    });

    // The single fixture file is both the first and the last slide, so both
    // arrows are disabled. They overlay the card-wide detail link, so a click
    // must be swallowed instead of falling through to it.
    await expect(dialog.getByText("1 / 1")).toBeVisible();
    for (const name of ["Previous slide", "Next slide"]) {
      const arrow = dialog.getByRole("button", { name });
      await expect(arrow).toBeDisabled();
      await arrow.click({ force: true });
    }

    await expect(ready).toHaveURL(/#\/discover/);
    await expect(dialog.getByText("Discovery", { exact: true })).toBeVisible();
  });

  test("closes with Escape", async ({ ready }) => {
    await openDiscover(ready);
    await closeTopDialog(ready);
    await expect(ready).toHaveURL(/#\/$/);
  });

  test("opens from command menu", async ({ ready }) => {
    await ready.keyboard.press("Control+KeyK");
    await ready.getByText("Discovery", { exact: true }).click();
    const dialog = ready.getByRole("dialog");
    await expect(dialog.getByText("Discovery", { exact: true })).toBeVisible();
    await expect(dialog.getByText(FIXTURE_FILE).first()).toBeVisible({
      timeout: 30_000,
    });
  });

  // The labels are longer in some languages, and the window goes down to 640px.
  for (const lang of ["en", "ja", "zh-CN", "ko", "fr", "es"]) {
    test(`keeps its buttons on screen in a narrow window (${lang})`, async ({
      app,
      ready,
    }) => {
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].setSize(640, 600),
      );
      await ready.evaluate((lang) => {
        localStorage.setItem("meguri.lang", lang);
        location.hash = "#/discover";
      }, lang);
      await ready.reload();
      const buttons = ready.getByRole("dialog").locator("header button");
      await expect(buttons.last()).toHaveAttribute("title", /\(Esc\)/);
      for (const button of await buttons.all()) {
        await expect(button).toBeInViewport({ ratio: 1 });
      }
    });
  }
});

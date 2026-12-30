import type { Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { codexHome, test, expect } from "./fixtures/app";
import {
  closeTopDialog,
  fileCard,
  openSettings,
  statusBar,
} from "./fixtures/helpers";
import { writePet } from "./fixtures/petSheet";

/** Coming back to the window is when the pets folders are read again. */
const refocus = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event("focus")));

test.describe("Pet", () => {
  test("stands on the floor above the status bar", async ({ ready }) => {
    const pet = ready.getByRole("button", { name: "Zabuton pet" });
    await expect(pet).toBeVisible();
    const box = (await pet.boundingBox())!;
    const bar = (await statusBar(ready).boundingBox())!;
    expect(Math.abs(box.y + box.height - bar.y)).toBeLessThanOrEqual(1);
  });

  test("opens Discover on a double-click", async ({ ready }) => {
    await ready.getByRole("button", { name: "Zabuton pet" }).dblclick();
    await expect(ready).toHaveURL(/#\/discover/);
  });

  test("falls back to the floor after being dragged up", async ({ ready }) => {
    const pet = ready.getByRole("button", { name: "Zabuton pet" });
    const start = (await pet.boundingBox())!;
    await ready.mouse.move(start.x + 20, start.y + 20);
    await ready.mouse.down();
    await ready.mouse.move(start.x + 220, start.y - 300, { steps: 5 });
    // The pet follows the pointer on the next frame, which can lag behind the last
    // move when the machine is busy (several workers), so wait for it.
    await expect
      .poll(async () => (await pet.boundingBox())!.y)
      .toBeLessThan(start.y - 200);
    await ready.mouse.up();
    await expect
      .poll(async () => Math.round((await pet.boundingBox())!.y))
      .toBe(Math.round(start.y));
    expect((await pet.boundingBox())!.x).toBeGreaterThan(start.x + 100);
  });

  test("eats a file card dropped on it", async ({ ready }) => {
    const pet = ready.getByRole("button", { name: "Zabuton pet" });
    await fileCard(ready).dragTo(pet);
    await expect(
      ready.getByText('Added 1 file to "Watch Later"'),
    ).toBeVisible();

    // The same file again: already queued.
    await fileCard(ready).dragTo(pet);
    await expect(ready.getByText('Already in "Watch Later"')).toBeVisible();
  });

  test("is put away from its menu and brought back in Settings", async ({
    ready,
  }) => {
    const pet = ready.getByRole("button", { name: "Zabuton pet" });
    await pet.click({ button: "right" });
    await ready.getByRole("menuitem", { name: "Put away" }).click();
    await expect(pet).toHaveCount(0);

    const dialog = await openSettings(ready);
    await dialog.getByRole("switch", { name: "Pet" }).click();
    await closeTopDialog(ready);
    await expect(pet).toBeVisible();
  });

  test("gives its place to a character from the pets folder", async ({
    ready,
    userDataDir,
  }) => {
    const pets = path.join(userDataDir, "pets");
    const zabuton = ready.getByRole("button", { name: "Zabuton pet" });
    await expect(zabuton).toBeVisible();

    const dialog = await openSettings(ready);
    await expect(
      dialog.getByRole("button", { name: "Zabuton", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    writePet(pets, "my robot #1", "Robot");
    await refocus(ready);
    await dialog.getByRole("button", { name: "Robot" }).click();
    await closeTopDialog(ready);

    // On the floor, at its own size, and really painted.
    const robot = ready.getByRole("button", { name: "Robot" });
    await expect(robot).toBeVisible();
    await expect(zabuton).toHaveCount(0);
    const box = (await robot.boundingBox())!;
    const bar = (await statusBar(ready).boundingBox())!;
    expect(box.height).toBeCloseTo(104, 0);
    expect(Math.abs(box.y + box.height - bar.y)).toBeLessThanOrEqual(1);
    const painted = () => ready.screenshot({ clip: box });
    const sprite = robot.locator("[data-pet-state]");
    const withSprite = await painted();
    await sprite.evaluate((el) => (el.style.visibility = "hidden"));
    expect((await painted()).equals(withSprite)).toBe(false);
    await sprite.evaluate((el) => (el.style.visibility = ""));

    await fileCard(ready).dragTo(robot);
    await expect(
      ready.getByText('Added 1 file to "Watch Later"'),
    ).toBeVisible();

    await ready.reload();
    await expect(robot).toBeVisible();

    // Its files are gone: the zabuton stands in, until they are back.
    fs.renameSync(pets, `${pets}-away`);
    await refocus(ready);
    await expect(zabuton).toBeVisible();
    fs.renameSync(`${pets}-away`, pets);
    await refocus(ready);
    await expect(robot).toBeVisible();
  });

  test("offers the characters installed for Codex", async ({
    ready,
    userDataDir,
  }) => {
    writePet(path.join(codexHome(userDataDir), "pets"), "cat", "Cat");
    const dialog = await openSettings(ready);
    await expect(
      dialog.getByRole("button", { name: "Cat Codex", exact: true }),
    ).toBeVisible();
  });
});

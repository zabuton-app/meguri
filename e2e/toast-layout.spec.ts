import { test, expect } from "./fixtures/app";

// Sonner puts the text and the buttons of a toast on one row and never shrinks
// the buttons, so two long labels squeezed the text to a few characters a line.
// The layout only exists in a browser, so it is pinned here.
test("a toast with two buttons keeps its text on full-width lines", async ({
  app,
  ready,
}) => {
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].webContents.send("update:available", {
      current: "0.17.0",
      latest: "0.18.0",
      available: true,
      url: "https://example.com/",
    });
  });

  const toast = ready
    .locator("[data-sonner-toast]")
    .filter({ hasText: "Version 0.18.0 is available" });
  await expect(toast).toHaveCSS("opacity", "1");

  const content = (await toast.locator("[data-content]").boundingBox())!;
  const skip = (await toast
    .getByRole("button", { name: "Skip this version" })
    .boundingBox())!;
  const open = (await toast
    .getByRole("button", { name: "Open release" })
    .boundingBox())!;

  // The buttons sit side by side on a row of their own, below the text.
  expect(skip.y).toBeGreaterThanOrEqual(content.y + content.height);
  expect(open.y).toBe(skip.y);
  expect(open.x - (skip.x + skip.width)).toBeLessThan(10);
});

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { I18nProvider } from "@/i18n/I18nProvider";
import { ResultsSkeleton } from "../ResultsSkeleton";

afterEach(cleanup);

const show = (view: "grid" | "list", wide: boolean) =>
  render(
    <I18nProvider>
      <ResultsSkeleton view={view} wide={wide} />
    </I18nProvider>,
  );

describe("ResultsSkeleton", () => {
  it("is announced as loading, and nothing else is read", () => {
    for (const [view, wide] of [
      ["grid", false],
      ["grid", true],
      ["list", false],
      ["list", true],
    ] as const) {
      const { unmount } = show(view, wide);
      const status = screen.getByRole("status");
      expect(status.getAttribute("aria-busy")).toBe("true");
      // Only the label is outside an aria-hidden subtree.
      const read = [...status.querySelectorAll("*")].filter(
        (el) =>
          el.children.length === 0 &&
          !el.closest("[aria-hidden=true]") &&
          el.textContent,
      );
      expect(read.map((el) => el.textContent)).toEqual(["Loading…"]);
      unmount();
    }
  });

  it("the phone's grid has three columns of square tiles", () => {
    const { container } = show("grid", false);
    const grid = container.querySelector<HTMLElement>("[data-skeleton-grid]");
    expect(grid?.style.gridTemplateColumns).toBe("repeat(3, minmax(0, 1fr))");
    expect(grid?.style.gap).toBe("3px");
    const tile = grid?.querySelector("[data-slot=skeleton]");
    expect(tile?.className).toContain("aspect-square");
  });

  it("the tablet's grid fits 160px tiles with a name line, as the grid does", () => {
    const { container } = show("grid", true);
    const grid = container.querySelector<HTMLElement>("[data-skeleton-grid]");
    expect(grid?.style.gridTemplateColumns).toBe(
      "repeat(auto-fill, minmax(160px, 1fr))",
    );
    expect(grid?.style.gap).toBe("10px");
    const tile = grid?.firstElementChild as HTMLElement;
    expect(tile.querySelectorAll("[data-slot=skeleton]")).toHaveLength(2);
  });

  it("the phone's list has rows as tall as the list's", () => {
    const { container } = show("list", false);
    const rows = container.querySelectorAll<HTMLElement>("[data-skeleton-row]");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].style.height).toBe("76px");
  });

  it("the tablet's table has the header and rows as tall as the table's", () => {
    const { container } = show("list", true);
    expect(screen.getByText("Name").closest("[aria-hidden=true]")).toBeTruthy();
    const rows = container.querySelectorAll<HTMLElement>("[data-skeleton-row]");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].style.height).toBe("56px");
  });

  it("has nothing to focus", () => {
    for (const [view, wide] of [
      ["grid", false],
      ["grid", true],
      ["list", false],
      ["list", true],
    ] as const) {
      const { container, unmount } = show(view, wide);
      expect(
        container.querySelectorAll("button, a, input, [tabindex]"),
      ).toHaveLength(0);
      unmount();
    }
  });
});

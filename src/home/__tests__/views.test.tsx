import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import type { FileRow } from "@/ipc/types";
import { sampleFileRow } from "@/test/fixtures";
import { renderWithProviders } from "@/test/renderWithProviders";
import { HOME_VIEWS } from "../views";
import type { HomeViewId } from "../modules";

const files = (count: number): FileRow[] =>
  Array.from({ length: count }, (_, i) => ({ ...sampleFileRow, id: i + 1 }));

function setup(view: HomeViewId, count: number, height = 414) {
  const View = HOME_VIEWS[view];
  renderWithProviders(
    <View
      files={files(count)}
      width={1200}
      height={height}
      renderCard={(file, variant) => (
        <span data-testid="card">{`${variant} ${file.id}`}</span>
      )}
    />,
  );
  return screen.queryAllByTestId("card").map((c) => c.textContent);
}

describe("Home's views", () => {
  it.each<[HomeViewId, number, number]>([
    ["wall", 0, 0],
    ["wall", 1, 1],
    ["wall", 60, 9],
    ["grid", 0, 0],
    ["grid", 1, 1],
    ["grid", 60, 12],
    ["list", 0, 0],
    ["list", 1, 1],
    ["list", 60, 20],
    ["list-medium", 60, 14],
    ["list-large", 60, 8],
    ["carousel", 0, 0],
    ["carousel", 1, 1],
    ["carousel", 60, 60],
  ])("the %s shows %i files as %i cards, in order", (view, count, shown) => {
    const variant =
      view === "wall"
        ? "overlay"
        : view.startsWith("list")
          ? view.replace("list", "row")
          : "caption";
    expect(setup(view, count)).toEqual(
      files(shown).map((f) => `${variant} ${f.id}`),
    );
  });

  it("gives the carousel its buttons", () => {
    setup("carousel", 60);
    expect(screen.getByRole("button", { name: /Previous/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Next/ })).toBeTruthy();
  });
});

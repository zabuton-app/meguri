import { describe, expect, it } from "vitest";
import { DEFAULT_LAYOUT, QUERY_FILTERS } from "../modules";

describe("Home's default modules", () => {
  it("are laid out as designed", () => {
    expect(
      DEFAULT_LAYOUT.map((m) => [m.query, m.view, m.x, m.y, m.w, m.h]),
    ).toEqual([
      ["suggestions", "wall", 0, 0, 4, 2],
      ["continue", "carousel", 0, 2, 2, 1],
      ["favorites", "carousel", 2, 2, 2, 1],
      ["opened", "grid", 0, 3, 4, 1],
    ]);
  });

  it("list what their queries say", () => {
    expect(QUERY_FILTERS).toEqual({
      suggestions: null,
      continue: { inProgress: true, sort: "accessed", sortDir: "desc" },
      favorites: { favorite: true, sort: "addedAt", sortDir: "desc" },
      opened: { sort: "accessed", sortDir: "desc" },
      added: { sort: "addedAt", sortDir: "desc" },
      music: { kinds: ["audio"], sort: "accessed", sortDir: "desc" },
    });
  });
});

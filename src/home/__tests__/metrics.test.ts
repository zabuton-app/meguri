import { describe, expect, it } from "vitest";
import { boxHeight, boxWidth, outerHeight, outerWidth } from "../metrics";

describe("the box a module leaves for its view", () => {
  it("is inside the panel, below the heading", () => {
    expect(outerHeight(1) - boxHeight(1)).toBe(12 + 36 + 12);
    expect(outerWidth(2, 1200) - boxWidth(outerWidth(2, 1200))).toBe(24);
  });

  it("has the height the views' rows are made for", () => {
    expect(boxHeight(1)).toBe(174);
    expect(boxHeight(2)).toBeGreaterThanOrEqual(414);
  });
});

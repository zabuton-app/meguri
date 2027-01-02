import { describe, expect, it } from "vitest";
import { gridFit, wallRows } from "../views/fit";

describe("wallRows", () => {
  it("fills the box with rows of mixed lengths", () => {
    expect(wallRows(60, 1200, 414)).toEqual([4, 5]);
    expect(wallRows(60, 1200, 174)).toEqual([4]);
  });

  it("stops where the files run out", () => {
    expect(wallRows(3, 1200, 414)).toEqual([3]);
    expect(wallRows(0, 1200, 414)).toEqual([]);
  });

  it("shows one file in the narrowest box", () => {
    expect(wallRows(60, 100, 174)).toEqual([1]);
  });
});

describe("gridFit", () => {
  it("takes the cards that fit whole", () => {
    expect(gridFit(1200, 174)).toEqual({ columns: 6, rows: 1 });
    expect(gridFit(1200, 414)).toEqual({ columns: 6, rows: 2 });
  });

  it("keeps one card in a box too small for it", () => {
    expect(gridFit(100, 50)).toEqual({ columns: 1, rows: 1 });
  });
});

import { describe, expect, it } from "vitest";
import { gridFit, listFit, wallRows } from "../views/fit";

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

describe("listFit", () => {
  it("fits rows in a module of one cell, in one column", () => {
    expect(listFit(290, 174, "small")).toEqual({ columns: 1, rows: 4 });
  });

  it("fits fewer of the larger rows", () => {
    expect(listFit(290, 174, "medium")).toEqual({ columns: 1, rows: 3 });
    expect(listFit(290, 174, "large")).toEqual({ columns: 1, rows: 2 });
  });

  it("splits a wide module into columns", () => {
    expect(listFit(930, 414, "small")).toEqual({ columns: 2, rows: 10 });
  });

  it("shows one file at least", () => {
    expect(listFit(100, 20, "small")).toEqual({ columns: 1, rows: 1 });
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

import { describe, expect, it } from "vitest";
import { toggleDuplicatesPatch } from "@/lib/duplicatesFilter";

describe("toggleDuplicatesPatch", () => {
  it("enables duplicates and selects the hash sort", () => {
    expect(toggleDuplicatesPatch({})).toStrictEqual({
      duplicates: true,
      sort: "hash",
      sortDir: undefined,
    });
  });

  it("replaces another sort and direction when enabling duplicates", () => {
    expect(
      toggleDuplicatesPatch({ sort: "name", sortDir: "desc" }),
    ).toStrictEqual({
      duplicates: true,
      sort: "hash",
      sortDir: undefined,
    });
  });

  it("clears the hash sort when disabling duplicates", () => {
    expect(
      toggleDuplicatesPatch({
        duplicates: true,
        sort: "hash",
        sortDir: "asc",
      }),
    ).toStrictEqual({
      duplicates: undefined,
      sort: undefined,
      sortDir: undefined,
    });
  });

  it("keeps another sort when disabling duplicates", () => {
    expect(
      toggleDuplicatesPatch({
        duplicates: true,
        sort: "name",
        sortDir: "desc",
      }),
    ).toStrictEqual({ duplicates: undefined });
  });
});

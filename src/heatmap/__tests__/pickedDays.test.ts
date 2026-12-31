import { describe, expect, it } from "vitest";
import type { SearchQuery } from "@/ipc/types";
import {
  isPicked,
  orderedRange,
  pickedDays,
  singleDay,
  withPickedDays,
} from "@/heatmap/pickedDays";
import { daySeconds, parseDay } from "@shared/day";

function secondsOn(day: string): [number, number] {
  const parsed = parseDay(day);
  if (!parsed) throw new Error(`Invalid test day: ${day}`);
  return daySeconds(parsed);
}

describe("pickedDays", () => {
  it("returns null when the query has no range for the metric", () => {
    expect(pickedDays({}, "played")).toBeNull();
  });

  it("keeps an open end when only one bound is set", () => {
    const [from] = secondsOn("2025-03-08");
    const [, to] = secondsOn("2025-03-10");

    expect(pickedDays({ playedFrom: from }, "played")).toEqual({
      from: "2025-03-08",
      to: null,
    });
    expect(pickedDays({ playedTo: to }, "played")).toEqual({
      from: null,
      to: "2025-03-10",
    });
  });
});

describe("singleDay", () => {
  it("returns the day only when both bounds are the same", () => {
    expect(singleDay({ from: "2025-03-08", to: "2025-03-08" })).toBe(
      "2025-03-08",
    );
    expect(singleDay({ from: "2025-03-08", to: "2025-03-09" })).toBeNull();
    expect(singleDay({ from: "2025-03-08", to: null })).toBeNull();
    expect(singleDay(null)).toBeNull();
  });
});

describe("isPicked", () => {
  it("includes both ends of a closed range", () => {
    const picked = { from: "2025-03-08", to: "2025-03-10" };
    expect(isPicked(picked, "2025-03-08")).toBe(true);
    expect(isPicked(picked, "2025-03-10")).toBe(true);
    expect(isPicked(picked, "2025-03-07")).toBe(false);
    expect(isPicked(picked, "2025-03-11")).toBe(false);
  });

  it("leaves an open end unbounded and returns false for null", () => {
    expect(isPicked({ from: "2025-03-08", to: null }, "2025-03-12")).toBe(true);
    expect(isPicked({ from: null, to: "2025-03-10" }, "2025-03-06")).toBe(true);
    expect(isPicked(null, "2025-03-08")).toBe(false);
  });
});

describe("orderedRange", () => {
  it("orders the same pair whichever day comes first", () => {
    expect(orderedRange("2025-03-08", "2025-03-10")).toEqual({
      from: "2025-03-08",
      to: "2025-03-10",
    });
    expect(orderedRange("2025-03-10", "2025-03-08")).toEqual({
      from: "2025-03-08",
      to: "2025-03-10",
    });
  });
});

describe("withPickedDays", () => {
  it("sets a range, preserves other conditions, and reads it back", () => {
    const range = { from: "2025-03-08", to: "2025-03-10" };
    const query: SearchQuery = {
      q: "sunset",
      tags: ["holiday"],
      favorite: true,
    };
    const updated = withPickedDays(query, "played", range);

    expect(updated).toMatchObject({
      q: "sunset",
      tags: ["holiday"],
      favorite: true,
    });
    expect(pickedDays(updated, "played")).toEqual(range);
  });

  it("removes a range and keeps other conditions", () => {
    const [from] = secondsOn("2025-03-08");
    const [, to] = secondsOn("2025-03-10");
    const query: SearchQuery = { q: "sunset", playedFrom: from, playedTo: to };

    expect(withPickedDays(query, "played", null)).toStrictEqual({
      q: "sunset",
    });
  });

  it("returns the same query when there is no range to remove", () => {
    const query: SearchQuery = { q: "sunset" };
    expect(withPickedDays(query, "played", null)).toBe(query);
  });
});

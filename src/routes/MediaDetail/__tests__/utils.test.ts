import { describe, expect, it } from "vitest";
import {
  fmtTime,
  isSameThumbSource,
  isThumbPendingFor,
  THUMB_SAME_SOURCE_EPS,
} from "../utils";

describe("fmtTime", () => {
  it("falls back to 0:00 for negative and non-finite times", () => {
    expect([
      fmtTime(-1),
      fmtTime(Number.NaN),
      fmtTime(Number.POSITIVE_INFINITY),
    ]).toEqual(["0:00", "0:00", "0:00"]);
  });

  it("formats minutes and the values around an hour", () => {
    expect([59, 60, 3599, 3600].map(fmtTime)).toEqual([
      "0:59",
      "1:00",
      "59:59",
      "1:00:00",
    ]);
  });

  it("uses two-digit minutes when hours are present", () => {
    expect(fmtTime(3660)).toBe("1:01:00");
  });

  it("cuts off fractions of a second", () => {
    expect(fmtTime(1.999)).toBe("0:01");
    expect(fmtTime(59.999)).toBe("0:59");
  });
});

describe("isSameThumbSource", () => {
  it("returns false when there is no thumbnail offset", () => {
    expect(isSameThumbSource(null, 0)).toBe(false);
  });

  it("matches offsets less than the threshold on either side", () => {
    const difference = THUMB_SAME_SOURCE_EPS / 2;
    expect(isSameThumbSource(10 - difference, 10)).toBe(true);
    expect(isSameThumbSource(10 + difference, 10)).toBe(true);
  });

  it("does not match an offset exactly at the threshold", () => {
    expect(isSameThumbSource(10 - THUMB_SAME_SOURCE_EPS, 10)).toBe(false);
    expect(isSameThumbSource(10 + THUMB_SAME_SOURCE_EPS, 10)).toBe(false);
  });
});

describe("isThumbPendingFor", () => {
  it("returns false when no thumbnail update is pending", () => {
    expect(isThumbPendingFor(undefined, 10, true)).toBe(false);
    expect(isThumbPendingFor(undefined, 10, false)).toBe(false);
  });

  it("follows the main thumbnail when reverting to automatic", () => {
    expect(isThumbPendingFor(null, 10, true)).toBe(true);
    expect(isThumbPendingFor(null, 10, false)).toBe(false);
  });

  it("marks only the scene being applied as pending", () => {
    expect(isThumbPendingFor(10, 10 + THUMB_SAME_SOURCE_EPS / 2, false)).toBe(
      true,
    );
    expect(isThumbPendingFor(10, 12, false)).toBe(false);
    expect(isThumbPendingFor(10, 12, true)).toBe(false);
  });
});

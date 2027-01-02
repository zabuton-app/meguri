import { describe, expect, it } from "vitest";
import { isTourAvailable } from "@/tour/availability";

describe("isTourAvailable", () => {
  const ranged = { versions: { from: "0.20.0", until: "0.22.0" } };

  it("is always true without a version range", () => {
    expect(isTourAvailable({}, "0.1.0", false)).toBe(true);
  });

  it("includes `from` and excludes `until`", () => {
    expect(isTourAvailable(ranged, "0.19.9", false)).toBe(false);
    expect(isTourAvailable(ranged, "0.20.0", false)).toBe(true);
    expect(isTourAvailable(ranged, "0.21.5", false)).toBe(true);
    expect(isTourAvailable(ranged, "0.22.0", false)).toBe(false);
  });

  it("takes either end on its own", () => {
    expect(
      isTourAvailable({ versions: { from: "0.20.0" } }, "9.0.0", false),
    ).toBe(true);
    expect(
      isTourAvailable({ versions: { until: "0.20.0" } }, "0.1.0", false),
    ).toBe(true);
  });

  it("counts a release candidate as its release", () => {
    expect(isTourAvailable(ranged, "0.20.0-rc.1", false)).toBe(true);
  });

  it("is true when the version is not known", () => {
    expect(isTourAvailable(ranged, "", false)).toBe(true);
  });

  it("ignores `from` in development, where the version is the last release", () => {
    expect(isTourAvailable(ranged, "0.19.0", true)).toBe(true);
    expect(isTourAvailable(ranged, "0.22.0", true)).toBe(false);
  });
});

// Checks every tour's definition, so that one added later needs no test of its
// own. What a tour points at is checked by e2e/tour.spec.ts.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { compareVersions } from "@shared/version";
import {
  FEATURE_TOURS,
  HELP_TOURS,
  type Tour,
  type TourVersions,
} from "@/tour/tours";

const ALL = [...HELP_TOURS, ...FEATURE_TOURS];
const VERSION = /^\d+\.\d+\.\d+$/;

function overlap(a: TourVersions = {}, b: TourVersions = {}): boolean {
  const before = (until?: string, from?: string) =>
    !!until && !!from && compareVersions(until, from) <= 0;
  return !before(a.until, b.from) && !before(b.until, a.from);
}

describe("tour definitions", () => {
  it("have ids of their own", () => {
    const ids = ALL.map((tour) => tour.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(ALL.map((tour): [string, Tour] => [tour.id, tour]))(
    "%s has steps and a valid version range",
    (_id, tour) => {
      expect(tour.steps.length).toBeGreaterThan(0);
      const { from, until } = tour.versions ?? {};
      if (from) expect(from).toMatch(VERSION);
      if (until) expect(until).toMatch(VERSION);
      if (from && until) expect(compareVersions(from, until)).toBeLessThan(0);
    },
  );

  // The guide's own check keeps the other languages to the same pages.
  it.each(ALL.flatMap((tour) => (tour.guide ? [[tour.id, tour.guide]] : [])))(
    "%s links to a page the guide has: %s",
    (_id, guide) => {
      if (guide.startsWith("https://")) return;
      const [page, heading] = guide.split("#");
      const file = path.join(process.cwd(), "guide", `${page}.md`);
      expect(fs.existsSync(file), `guide/${page}.md`).toBe(true);
      if (heading) {
        expect(fs.readFileSync(file, "utf8")).toContain(`{#${heading}}`);
      }
    },
  );

  // Its "?" button starts the one tour of the screen.
  it("leave one tour per screen, the list aside", () => {
    const clashes = HELP_TOURS.flatMap((a, i) =>
      HELP_TOURS.slice(i + 1)
        .filter(
          (b) =>
            a.screen !== "home" &&
            a.screen === b.screen &&
            overlap(a.versions, b.versions),
        )
        .map((b) => `${a.id} / ${b.id}`),
    );
    expect(clashes).toEqual([]);
  });
});

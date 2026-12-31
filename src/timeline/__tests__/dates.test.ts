import { describe, expect, it } from "vitest";
import type { FileRow } from "@/ipc/types";
import {
  dayLabel,
  monthLabel,
  monthOf,
  railKeyOf,
  sectionKeyOf,
  yearOf,
} from "@/timeline/dates";
import { UNDATED } from "@/timeline/layout";

// Local noon, so the timestamp falls on the same calendar day in every time zone.
function noon(year: number, month: number, day: number): number {
  return Math.floor(new Date(year, month - 1, day, 12).getTime() / 1000);
}

function fileWith(
  dates: Partial<Pick<FileRow, "capturedAt" | "btime" | "addedAt">>,
) {
  const row: FileRow = {
    id: 1,
    workspaceId: "ws",
    relPath: "a.mp4",
    kind: "video",
    ext: "mp4",
    size: 100,
    width: 1920,
    height: 1080,
    duration: 60,
    favorite: 0,
    rating: 0,
    thumbStatus: "done",
    hasThumb: 1,
    capturedAt: null,
    btime: null,
    addedAt: noon(2024, 1, 1),
    lastAccessedAt: null,
    resumePosition: null,
    progress: null,
    ...dates,
  };
  return row;
}

describe("sectionKeyOf", () => {
  it("reads capturedAt on the captured axis", () => {
    const file = fileWith({
      capturedAt: noon(2026, 10, 15),
      btime: noon(2025, 3, 2),
      addedAt: noon(2024, 1, 1),
    });
    expect(sectionKeyOf(file, "captured")).toBe("2026-10-15");
  });

  it("reads btime on the btime axis", () => {
    const file = fileWith({
      capturedAt: noon(2026, 10, 15),
      btime: noon(2025, 3, 2),
      addedAt: noon(2024, 1, 1),
    });
    expect(sectionKeyOf(file, "btime")).toBe("2025-03-02");
  });

  it("reads addedAt on the added axis", () => {
    const file = fileWith({
      capturedAt: noon(2026, 10, 15),
      btime: noon(2025, 3, 2),
      addedAt: noon(2024, 1, 1),
    });
    expect(sectionKeyOf(file, "added")).toBe("2024-01-01");
  });

  it("pads a single-digit month and day", () => {
    const file = fileWith({ addedAt: noon(2026, 3, 5) });
    expect(sectionKeyOf(file, "added")).toBe("2026-03-05");
  });

  it("returns UNDATED when the axis date is missing, even when another date is set", () => {
    expect(
      sectionKeyOf(
        fileWith({
          capturedAt: null,
          btime: noon(2025, 3, 2),
          addedAt: noon(2024, 1, 1),
        }),
        "captured",
      ),
    ).toBe(UNDATED);
    expect(
      sectionKeyOf(
        fileWith({
          capturedAt: noon(2026, 10, 15),
          btime: null,
          addedAt: noon(2024, 1, 1),
        }),
        "btime",
      ),
    ).toBe(UNDATED);
  });

  it("returns UNDATED when the file has no date at all", () => {
    const file = fileWith({ capturedAt: null, btime: null });
    for (const axis of ["captured", "btime"] as const)
      expect(sectionKeyOf(file, axis)).toBe(UNDATED);
  });
});

describe("railKeyOf", () => {
  it("gives the month of a day's section", () => {
    expect(railKeyOf("2026-10-15")).toBe("2026-10");
  });

  it("keeps the undated section as it is", () => {
    expect(railKeyOf(UNDATED)).toBe(UNDATED);
  });
});

describe("monthOf and yearOf", () => {
  it("takes the month from a day", () => {
    expect(monthOf("2026-10-15")).toBe("2026-10");
    expect(monthOf("2026-01-01")).toBe("2026-01");
  });

  it("takes the year from a month", () => {
    expect(yearOf("2026-10")).toBe("2026");
    expect(yearOf("1999-12")).toBe("1999");
  });
});

describe("monthLabel", () => {
  it("names the month in the given language", () => {
    expect(monthLabel("2026-10", "en")).toBe("October 2026");
    expect(monthLabel("2026-10", "ja")).toBe("2026年10月");
  });

  it("returns the text unchanged when it is not a valid month", () => {
    for (const bad of ["", "2026", "2026-13", "2026-00", "2026-10-15"])
      expect(monthLabel(bad, "en")).toBe(bad);
  });
});

describe("dayLabel", () => {
  it("names the day in the given language", () => {
    expect(dayLabel("2026-10-06", "en")).toBe("October 6, 2026");
    expect(dayLabel("2026-10-06", "ja")).toBe("2026年10月6日");
  });

  it("returns the text unchanged when it is not a valid day", () => {
    for (const bad of ["", "2026-10", "2026-02-31", "2026-13-01"])
      expect(dayLabel(bad, "en")).toBe(bad);
  });
});

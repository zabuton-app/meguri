import { describe, expect, it } from "vitest";
import type { FileRow } from "@/ipc/types";
import type { TFunc } from "@/i18n/I18nProvider";
import { en } from "@/i18n/locales/en";
import { formatDate } from "@/lib/dates";
import { sampleFileRow } from "@/test/fixtures";
import { detailLine } from "../detailLine";

const t: TFunc = (key, params) => {
  const text = (en as Record<string, unknown>)[key];
  return String(text).replace(/\{(\w+)\}/g, (_m, name: string) =>
    String(params?.[name]),
  );
};
const row = (over: Partial<FileRow>): FileRow => ({
  ...sampleFileRow,
  ...over,
});

describe("detailLine", () => {
  it("says why a file is suggested", () => {
    const file = row({ discoverReason: { kind: "neverOpened" } });
    expect(detailLine("suggestions", file, t, "en")).toBe("Never opened");
    expect(detailLine("suggestions", row({}), t, "en")).toBe("");
  });

  it("says how much is left to watch", () => {
    const at = (duration: number | null, resumePosition: number | null) =>
      detailLine("continue", row({ duration, resumePosition }), t, "en");
    expect(at(600, 360)).toBe("4 min left");
    // Seconds from the end is still something left.
    expect(at(600, 590)).toBe("1 min left");
    expect(at(null, 360)).toBe("");
  });

  it("gives a favorite's rating", () => {
    expect(detailLine("favorites", row({ rating: 4 }), t, "en")).toBe("★★★★");
    expect(detailLine("favorites", row({ rating: 0 }), t, "en")).toBe("");
  });

  it("dates when a file was opened", () => {
    const at = 1_700_000_000;
    expect(detailLine("opened", row({ lastAccessedAt: at }), t, "en")).toBe(
      formatDate(new Date(at * 1000), "en"),
    );
    expect(detailLine("opened", row({ lastAccessedAt: null }), t, "en")).toBe(
      "",
    );
  });

  it("dates when a file was added, and when music was opened", () => {
    const file = row({ addedAt: 1_600_000_000, lastAccessedAt: 1_700_000_000 });
    const date = (at: number) => formatDate(new Date(at * 1000), "en");
    expect(detailLine("added", file, t, "en")).toBe(date(1_600_000_000));
    expect(detailLine("music", file, t, "en")).toBe(date(1_700_000_000));
  });

  it("gives the rating in a smart collection", () => {
    expect(detailLine("saved:x", row({ rating: 3 }), t, "en")).toBe("★★★");
  });
});

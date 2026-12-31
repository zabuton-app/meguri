import { File, Film, ImageIcon, Music } from "lucide-react";
import { describe, expect, it } from "vitest";
import {
  hasTimeline,
  kindIcon,
  kindLabel,
  kindLabelKey,
  normalizeKinds,
} from "@/lib/mediaKind";

describe("media kinds", () => {
  const t = (key: string) => `translated ${key}`;

  it.each([
    { kind: "video", icon: Film, timeline: true },
    { kind: "image", icon: ImageIcon, timeline: false },
    { kind: "audio", icon: Music, timeline: true },
  ])(
    "maps $kind to its label, icon and timeline",
    ({ kind, icon, timeline }) => {
      expect(kindLabelKey(kind)).toBe(`kind.${kind}`);
      expect(kindLabel(t, kind)).toBe(`translated kind.${kind}`);
      expect(kindIcon(kind)).toBe(icon);
      expect(hasTimeline(kind)).toBe(timeline);
    },
  );

  it("shows an unknown kind as a plain file with its original name", () => {
    expect(kindLabelKey("document")).toBeNull();
    expect(kindLabel(t, "document")).toBe("document");
    expect(kindIcon("document")).toBe(File);
    expect(hasTimeline("document")).toBe(false);
  });
});

describe("normalizeKinds", () => {
  it("clears the filter when no kinds or all known kinds are selected", () => {
    expect(normalizeKinds(undefined)).toBeUndefined();
    expect(normalizeKinds([])).toBeUndefined();
    expect(normalizeKinds(["audio", "video", "image"])).toBeUndefined();
  });

  it("orders a partial selection and drops repeats", () => {
    expect(normalizeKinds(["audio", "video", "audio"])).toEqual([
      "video",
      "audio",
    ]);
  });

  it("keeps unknown kinds after the known ones even when all known kinds are selected", () => {
    expect(
      normalizeKinds(["document", "audio", "image", "document", "video"]),
    ).toEqual(["video", "image", "audio", "document"]);
  });
});

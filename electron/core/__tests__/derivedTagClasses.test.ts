import { describe, expect, it } from "vitest";
import { codecTagName, durationClass } from "../derivedTagClasses.js";

describe("codecTagName", () => {
  it("ignores case and surrounding whitespace", () => {
    expect(codecTagName(" H264 ", {})).toBe("h264");
    expect(codecTagName("hevc", {})).toBe("hevc");
  });

  it("uses the alias when there is one", () => {
    expect(codecTagName("HEVC", { hevc: "h265" })).toBe("h265");
  });

  it("returns null for names that do not look like codecs", () => {
    expect(codecTagName("", {})).toBeNull();
    expect(codecTagName("h", {})).toBeNull();
    expect(codecTagName("abcdefghijklmnopq", {})).toBeNull();
    expect(codecTagName("pcm_s16le", {})).toBeNull();
  });

  it("uses an alias even when the name does not look like a codec", () => {
    expect(codecTagName("pcm_s16le", { pcm_s16le: "pcm" })).toBe("pcm");
  });
});

describe("durationClass", () => {
  it("classifies at the limits", () => {
    expect(durationClass(59.9)).toBe("short");
    expect(durationClass(60)).toBe("medium");
    expect(durationClass(1800)).toBe("medium");
    expect(durationClass(1800.1)).toBe("long");
  });
});

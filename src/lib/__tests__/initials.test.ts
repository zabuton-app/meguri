import { describe, expect, it } from "vitest";
import { initials } from "@/lib/initials";

describe("initials", () => {
  it("takes two alphanumerics, upper-cased", () => {
    expect(initials("Photos")).toBe("PH");
    expect(initials("my videos 2")).toBe("MY");
  });

  it("takes the first two characters of other scripts", () => {
    expect(initials("写真")).toBe("写真");
  });

  it("keeps emoji graphemes intact in the fallback", () => {
    expect(initials("旅🎥館")).toBe("旅🎥");
    expect(initials("A👨‍👩‍👧‍👦!")).toBe("A👨‍👩‍👧‍👦");
  });

  it("falls back to the first characters when fewer than two alphanumerics", () => {
    expect(initials("a")).toBe("a");
  });

  it("shows a question mark for a blank label", () => {
    expect(initials("  ")).toBe("?");
  });
});

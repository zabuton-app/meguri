import { describe, expect, it } from "vitest";
import { guideUrl } from "@/tour/guide";

describe("guideUrl", () => {
  it("opens the page in the app's language, English at the root", () => {
    expect(guideUrl("discovery", "en")).toBe(
      "https://zabuton-app.github.io/meguri/guide/discovery",
    );
    expect(guideUrl("discovery", "zh-CN")).toBe(
      "https://zabuton-app.github.io/meguri/guide/zh-CN/discovery",
    );
  });

  it("keeps a heading", () => {
    expect(guideUrl("getting-started#apt", "ja")).toBe(
      "https://zabuton-app.github.io/meguri/guide/ja/getting-started#apt",
    );
  });

  it("opens a full URL as it is", () => {
    expect(guideUrl("https://example.com/help", "ja")).toBe(
      "https://example.com/help",
    );
  });
});

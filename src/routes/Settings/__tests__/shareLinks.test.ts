import { describe, expect, it } from "vitest";
import { buildShareUrl, SHARE_SITE_URL } from "../shareLinks";

const TEXT = "Meguri is a local-first library for videos, photos, and audio.";

describe("buildShareUrl", () => {
  it.each([
    ["x", "https://x.com/intent/tweet"],
    ["bluesky", "https://bsky.app/intent/compose"],
    ["reddit", "https://www.reddit.com/submit"],
  ] as const)("builds the %s compose URL", (service, expectedUrl) => {
    const result = new URL(buildShareUrl(service, TEXT));

    expect(`${result.origin}${result.pathname}`).toBe(expectedUrl);
    if (service === "x") {
      expect(result.searchParams.get("text")).toBe(TEXT);
      expect(result.searchParams.get("url")).toBe(SHARE_SITE_URL);
    } else if (service === "bluesky") {
      expect(result.searchParams.get("text")).toBe(`${TEXT} ${SHARE_SITE_URL}`);
    } else {
      expect(result.searchParams.get("title")).toBe(TEXT);
      expect(result.searchParams.get("url")).toBe(SHARE_SITE_URL);
    }
  });
});

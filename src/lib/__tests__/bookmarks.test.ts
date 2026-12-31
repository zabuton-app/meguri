import { describe, expect, it } from "vitest";
import { BOOKMARK_NEAR_EPS, findNearestBookmark } from "@/lib/bookmarks";
import type { SceneBookmark } from "@/ipc/types";

const bookmark = (id: number, sec: number): SceneBookmark => ({
  id,
  sec,
  createdAt: 0,
});

describe("findNearestBookmark", () => {
  it("returns null without bookmarks", () => {
    expect(findNearestBookmark(undefined, 10)).toBeNull();
    expect(findNearestBookmark([], 10)).toBeNull();
  });

  it("returns null when every bookmark is too far away", () => {
    const bookmarks = [
      bookmark(1, 100 - BOOKMARK_NEAR_EPS * 2),
      bookmark(2, 100 + BOOKMARK_NEAR_EPS * 2),
    ];
    expect(findNearestBookmark(bookmarks, 100)).toBeNull();
  });

  it("finds a bookmark before or after the position", () => {
    const before = bookmark(1, 100 - BOOKMARK_NEAR_EPS / 2);
    const after = bookmark(2, 100 + BOOKMARK_NEAR_EPS / 2);
    expect(findNearestBookmark([before], 100)).toBe(before);
    expect(findNearestBookmark([after], 100)).toBe(after);
  });

  it("includes a bookmark exactly at the limit, but not one just beyond it", () => {
    const beforeLimit = bookmark(1, 100 - BOOKMARK_NEAR_EPS);
    const afterLimit = bookmark(2, 100 + BOOKMARK_NEAR_EPS);
    expect(findNearestBookmark([beforeLimit], 100)).toBe(beforeLimit);
    expect(findNearestBookmark([afterLimit], 100)).toBe(afterLimit);

    const beforeBeyond = bookmark(3, 100 - BOOKMARK_NEAR_EPS - 0.01);
    const afterBeyond = bookmark(4, 100 + BOOKMARK_NEAR_EPS + 0.01);
    expect(findNearestBookmark([beforeBeyond, afterBeyond], 100)).toBeNull();
  });

  it("returns the closest bookmark in range, whatever the order", () => {
    const far = bookmark(1, 100 - BOOKMARK_NEAR_EPS * 0.75);
    const closest = bookmark(2, 100 + BOOKMARK_NEAR_EPS * 0.25);
    const middle = bookmark(3, 100 + BOOKMARK_NEAR_EPS * 0.5);
    expect(findNearestBookmark([closest, middle, far], 100)).toBe(closest);
    expect(findNearestBookmark([far, closest, middle], 100)).toBe(closest);
    expect(findNearestBookmark([far, middle, closest], 100)).toBe(closest);
  });
});

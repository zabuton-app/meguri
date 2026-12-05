import { describe, expect, it } from "vitest";
import { nextAbLoop, pastLoopEnd } from "@/lib/abLoop";

describe("nextAbLoop", () => {
  it("marks A, then B, then clears", () => {
    const a = nextAbLoop(null, 10);
    expect(a).toEqual({ a: 10, b: null });
    const ab = nextAbLoop(a, 20);
    expect(ab).toEqual({ a: 10, b: 20 });
    expect(nextAbLoop(ab, 30)).toBeNull();
  });

  it("swaps a B marked before A", () => {
    expect(nextAbLoop({ a: 20, b: null }, 10)).toEqual({ a: 10, b: 20 });
  });

  it("ignores a B marked on A itself", () => {
    const loop = { a: 10, b: null };
    expect(nextAbLoop(loop, 10)).toBe(loop);
  });
});

describe("pastLoopEnd", () => {
  it("is true once playback reaches B", () => {
    const loop = { a: 10, b: 20 };
    expect(pastLoopEnd(loop, 19.9)).toBe(false);
    expect(pastLoopEnd(loop, 20)).toBe(true);
    expect(pastLoopEnd(loop, 25)).toBe(true);
  });

  it("is false with no loop or only A", () => {
    expect(pastLoopEnd(null, 50)).toBe(false);
    expect(pastLoopEnd({ a: 10, b: null }, 50)).toBe(false);
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  frameStep,
  frameUrl,
  quantizeFrameTime,
  useFramePreview,
} from "../player/framePreview";

class FakeImage {
  static instances: FakeImage[] = [];
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  src = "";
  constructor() {
    FakeImage.instances.push(this);
  }
}

afterEach(() => {
  FakeImage.instances = [];
  vi.unstubAllGlobals();
});

describe("frame times", () => {
  it("quantizes to max(1 s, duration / 200)", () => {
    expect(frameStep(100)).toBe(1);
    expect(frameStep(4000)).toBe(20);
    expect(quantizeFrameTime(47.9, 4000)).toBe(40);
    expect(quantizeFrameTime(12.7, 100)).toBe(12);
  });

  it("builds the frame url", () => {
    expect(frameUrl("http://h", "ws1", 7, 12)).toBe(
      "http://h/ws/ws1/frame/7?t=12&q=low",
    );
  });
});

describe("useFramePreview", () => {
  function setup(initial: string | null) {
    vi.stubGlobal("Image", FakeImage);
    return renderHook(({ url }) => useFramePreview(url), {
      initialProps: { url: initial },
    });
  }
  const finish = (i: number) =>
    act(() => {
      FakeImage.instances[i].onload?.();
    });

  it("loads one image at a time and the latest wanted wins", () => {
    const { result, rerender } = setup("A");
    expect(result.current).toBeNull();
    rerender({ url: "B" });
    rerender({ url: "C" });
    expect(FakeImage.instances.map((i) => i.src)).toEqual(["A"]);
    finish(0);
    expect(result.current).toBe("A");
    expect(FakeImage.instances.map((i) => i.src)).toEqual(["A", "C"]);
    finish(1);
    expect(result.current).toBe("C");
  });

  it("shows an already loaded url at once", () => {
    const { result, rerender } = setup("A");
    finish(0);
    rerender({ url: "B" });
    finish(1);
    rerender({ url: "A" });
    expect(result.current).toBe("A");
    expect(FakeImage.instances).toHaveLength(2);
  });

  it("a failed frame does not block the next", () => {
    const { result, rerender } = setup("A");
    rerender({ url: "B" });
    act(() => {
      FakeImage.instances[0].onerror?.();
    });
    expect(FakeImage.instances.map((i) => i.src)).toEqual(["A", "B"]);
    finish(1);
    expect(result.current).toBe("B");
  });

  it("does not ask for a failed frame again while it stays wanted", () => {
    const { rerender } = setup("A");
    act(() => {
      FakeImage.instances[0].onerror?.();
    });
    rerender({ url: "A" });
    expect(FakeImage.instances).toHaveLength(1);
  });

  it("is empty when nothing is wanted", () => {
    const { result, rerender } = setup("A");
    finish(0);
    rerender({ url: null });
    expect(result.current).toBeNull();
  });

  it("a new wanted url does not show the previous drag's last frame", () => {
    const { result, rerender } = setup("A");
    finish(0);
    expect(result.current).toBe("A");
    rerender({ url: null });
    rerender({ url: "B" });
    expect(result.current).toBeNull();
    finish(1);
    expect(result.current).toBe("B");
  });
});

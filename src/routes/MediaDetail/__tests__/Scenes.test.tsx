import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { Scenes } from "@/routes/MediaDetail/Scenes";
import { sceneIndexAtPosition } from "@/routes/MediaDetail/scenePosition";

vi.mock("@/settings/PreferencesProvider", () => ({
  usePreferences: () => ({ sceneCount: 3 }),
}));
vi.mock("@/hooks/usePrefersReducedMotion", () => ({
  usePrefersReducedMotion: () => false,
}));

const frameImages = (container: HTMLElement) =>
  container.querySelectorAll('img[src*="/frame/"]');
const placeholders = (container: HTMLElement) =>
  container.querySelectorAll('[data-testid="scene-placeholder"]');

function scenes(
  id: number,
  currentSceneIndex: number | null = null,
  size: Pick<ComponentProps<typeof Scenes>, "width" | "height"> = {
    width: 1920,
    height: 1080,
  },
) {
  return (
    <Scenes
      id={id}
      total={600}
      {...size}
      currentSceneIndex={currentSceneIndex}
      mediaBase="http://media"
      wsId="ws"
      thumbOffsetSec={null}
      pendingThumbSec={undefined}
      mainThumbUrl={null}
      mainThumbPending={false}
      onSeek={() => {}}
      onSetMainThumb={() => {}}
      t={(key: string) => key}
    />
  );
}

describe("sceneIndexAtPosition", () => {
  it.each([
    [0, 0],
    [100, 0],
    [299, 0],
    [300, 1],
    [499, 1],
    [500, 2],
    [900, 2],
  ])("returns the correct scene at position %i", (position, expected) => {
    expect(sceneIndexAtPosition(600, position, 3)).toBe(expected);
  });

  it("waits for a finite duration and position", () => {
    expect(sceneIndexAtPosition(null, 0, 3)).toBeNull();
    expect(sceneIndexAtPosition(600, Number.NaN, 3)).toBeNull();
    expect(sceneIndexAtPosition(600, 0, Number.NaN)).toBeNull();
  });
});

describe("Scenes frame requests", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("does not request scene frames until the file has been shown for a while", () => {
    const { container, rerender } = render(scenes(1));
    // Skimming past a file must not queue frame extraction for it.
    expect(frameImages(container).length).toBe(0);
    expect(placeholders(container).length).toBe(3);

    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(frameImages(container).length).toBe(3);
    expect(placeholders(container).length).toBe(0);

    // Moving on to another file restarts the delay.
    rerender(scenes(2));
    expect(frameImages(container).length).toBe(0);
    expect(placeholders(container).length).toBe(3);

    // Returning to the first file must wait for the delay again, not reuse the old grant.
    rerender(scenes(1));
    expect(frameImages(container).length).toBe(0);
    expect(placeholders(container).length).toBe(3);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(frameImages(container).length).toBe(3);
    expect(placeholders(container).length).toBe(0);
  });

  /** The widths of the scenes' boxes, waiting for their frames or not. */
  const boxWidths = (container: HTMLElement) =>
    [
      ...container.querySelectorAll<HTMLElement>(
        '[data-testid="scene-placeholder"] > *, img[src*="/frame/"]',
      ),
    ].map((el) => el.style.width);
  const loadFrame = (img: Element, width: number, height: number) => {
    Object.defineProperty(img, "naturalWidth", { value: width });
    Object.defineProperty(img, "naturalHeight", { value: height });
    fireEvent.load(img);
  };

  it.each([
    ["wide", { width: 2400, height: 1000 }, "14.4rem"],
    ["portrait", { width: 1080, height: 1920 }, "3.375rem"],
    ["unknown", { width: null, height: null }, "10rem"],
  ])(
    "keeps the boxes of a video of %s size as its frames load",
    (_name, size, width) => {
      const { container } = render(scenes(1, 0, size));
      const boxes = [width, width, width];
      expect(boxWidths(container)).toEqual(boxes);
      act(() => {
        vi.advanceTimersByTime(400);
      });
      expect(boxWidths(container)).toEqual(boxes);
      // As the media server scales them: an even height.
      if (size.width)
        loadFrame(
          frameImages(container)[1],
          320,
          2 * Math.round((160 * size.height) / size.width),
        );
      expect(boxWidths(container)).toEqual(boxes);
    },
  );

  it("fits the boxes to the frames, and centers again, when the file's size is not theirs", () => {
    // Rotated by its metadata: stored as landscape, shown as portrait.
    const { container } = render(scenes(1, 2));
    const scrollTo = vi.fn();
    Object.defineProperty(
      container.querySelector('[data-slot="scroll-area-viewport"]'),
      "scrollTo",
      { value: scrollTo },
    );
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(scrollTo).toHaveBeenCalledTimes(1);
    loadFrame(frameImages(container)[0], 1080, 1920);
    expect(boxWidths(container)).toEqual(["3.375rem", "3.375rem", "3.375rem"]);
    expect(scrollTo).toHaveBeenCalledTimes(2);
    loadFrame(frameImages(container)[1], 1080, 1920);
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it("marks the current scene for assistive technology", () => {
    const { container } = render(scenes(1, 1));
    act(() => {
      vi.advanceTimersByTime(400);
    });

    const current = container.querySelector('button[aria-current="true"]');
    expect(current?.querySelector("img")?.getAttribute("src")).toContain(
      "?t=300",
    );
    expect(
      container.querySelectorAll('button[aria-current="true"]'),
    ).toHaveLength(1);
  });

  it.each([
    [0, 0],
    [2, 1],
  ])("opened at scene %i, scrolls the row %i time(s)", (index, times) => {
    const { container } = render(scenes(1, index));
    const scrollTo = vi.fn();
    Object.defineProperty(
      container.querySelector('[data-slot="scroll-area-viewport"]'),
      "scrollTo",
      { value: scrollTo },
    );
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(scrollTo).toHaveBeenCalledTimes(times);
  });

  it("centers changed scenes in the row and holds auto-scroll after user input", () => {
    const { container, rerender } = render(scenes(1, 0));
    act(() => {
      vi.advanceTimersByTime(400);
    });

    const viewport = container.querySelector(
      '[data-slot="scroll-area-viewport"]',
    ) as HTMLDivElement;
    const scrollTo = vi.fn();
    Object.defineProperty(viewport, "scrollTo", {
      configurable: true,
      value: scrollTo,
    });
    Object.defineProperty(viewport, "clientWidth", {
      configurable: true,
      value: 100,
    });
    Object.defineProperty(viewport, "scrollLeft", {
      configurable: true,
      value: 10,
    });
    Object.defineProperty(viewport, "getBoundingClientRect", {
      configurable: true,
      value: () => new DOMRect(20, 0, 100, 120),
    });
    const buttons = [...frameImages(container)].map(
      (image) => image.closest("button") as HTMLButtonElement,
    );
    buttons.forEach((button, index) => {
      Object.defineProperty(button, "getBoundingClientRect", {
        configurable: true,
        value: () => new DOMRect(20 + index * 180, 0, 160, 96),
      });
    });

    rerender(scenes(1, 1));
    expect(scrollTo).toHaveBeenCalledWith({ left: 220, behavior: "smooth" });

    scrollTo.mockClear();
    fireEvent.wheel(viewport);
    rerender(scenes(1, 2));
    expect(scrollTo).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    rerender(scenes(1, 0));
    expect(scrollTo).toHaveBeenCalledWith({ left: 40, behavior: "smooth" });
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

function scenes(id: number, currentSceneIndex: number | null = null) {
  return (
    <Scenes
      id={id}
      total={600}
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

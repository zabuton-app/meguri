import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { I18nProvider } from "@/i18n/I18nProvider";
import { SceneStrip, sceneTimes } from "../player/SceneStrip";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const scrollIntoView = vi.fn();
Element.prototype.scrollIntoView = scrollIntoView;

function strip(position: number, onSeek = vi.fn()) {
  const scenes = sceneTimes(120, [7]);
  const ui = (p: number) => (
    <I18nProvider>
      <SceneStrip
        scenes={scenes}
        position={p}
        onSeek={onSeek}
        frameAt={(s) => `/f/${s}`}
      />
    </I18nProvider>
  );
  const view = render(ui(position));
  return { ...view, at: (p: number) => view.rerender(ui(p)), onSeek };
}

describe("sceneTimes", () => {
  it("12 even scenes plus bookmarks in order", () => {
    const s = sceneTimes(120, [50, 7]);
    expect(s.map((x) => x.sec)).toEqual([
      5, 7, 15, 25, 35, 45, 50, 55, 65, 75, 85, 95, 105, 115,
    ]);
    expect(s.filter((x) => x.bookmark).map((x) => x.sec)).toEqual([7, 50]);
  });

  it("a bookmark on an even scene's second replaces it", () => {
    const s = sceneTimes(120, [5]);
    expect(s).toHaveLength(12);
    expect(s[0]).toEqual({ sec: 5, bookmark: true });
  });
});

describe("sceneTimes edge cases", () => {
  it("a short clip has no repeated seconds", () => {
    const secs = sceneTimes(5, []).map((x) => x.sec);
    expect(new Set(secs).size).toBe(secs.length);
    expect(secs).toEqual([...secs].sort((a, b) => a - b));
  });

  it("drops bookmarks outside the clip", () => {
    const s = sceneTimes(120, [-1, 130, 120]);
    expect(s.filter((x) => x.bookmark).map((x) => x.sec)).toEqual([120]);
  });
});

describe("SceneStrip", () => {
  it("tapping a tile seeks there", () => {
    const { onSeek } = strip(0);
    fireEvent.click(screen.getByRole("button", { name: "Go to 0:25" }));
    expect(onSeek).toHaveBeenCalledWith(25);
  });

  it("outlines the tile containing the position", () => {
    strip(30);
    const tile = (name: string) => screen.getByRole("button", { name });
    expect(tile("Go to 0:25").getAttribute("aria-current")).toBe("true");
    expect(tile("Go to 0:35").getAttribute("aria-current")).toBeNull();
  });

  it("marks bookmark tiles", () => {
    strip(0);
    expect(screen.getByRole("img", { name: "Bookmark at 0:07" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: "Bookmark at 0:25" })).toBeNull();
  });

  it("scrolls the current tile into view on playback, not while the user scrolls", () => {
    vi.useFakeTimers();
    const { at } = strip(0);
    scrollIntoView.mockClear();
    at(30);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);

    fireEvent.pointerDown(screen.getByRole("list", { name: "Scenes" }));
    scrollIntoView.mockClear();
    at(40);
    expect(scrollIntoView).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(2100);
    });
    at(50);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });
});

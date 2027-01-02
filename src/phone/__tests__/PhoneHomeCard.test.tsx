import { afterEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import type { CardVariant } from "@/home/views";
import { I18nProvider } from "@/i18n/I18nProvider";
import type { FileRow } from "@/ipc/types";
import { PhoneHomeCard } from "../home/PhoneHomeCard";
import { LONG_PRESS_MS } from "../useLongPress";

const file = (over: Partial<FileRow> = {}) =>
  ({
    id: 1,
    workspaceId: "a",
    relPath: "dir/clip.mp4",
    kind: "video",
    ext: "mp4",
    size: 1,
    duration: 65,
    rating: 0,
    favorite: 0,
    hasThumb: 1,
    thumbStatus: "done",
    ...over,
  }) as FileRow;

const show = (
  variant: CardVariant,
  over: Partial<FileRow> = {},
  queued = false,
) => {
  const onOpen = vi.fn();
  const onMenu = vi.fn();
  render(
    <I18nProvider>
      <PhoneHomeCard
        file={file(over)}
        detail="3 min left"
        variant={variant}
        queued={queued}
        onOpen={onOpen}
        onMenu={onMenu}
      />
    </I18nProvider>,
  );
  return { button: screen.getByRole("button"), onOpen, onMenu };
};

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("a file on a phone's Home", () => {
  it.each([
    ["row", "media-row"],
    ["row-medium", "media-row"],
    ["row-large", "media-row"],
    ["caption", "media-card"],
    ["overlay", "media-card"],
  ] as const)("as %s is a %s", (variant, slot) => {
    const { button } = show(variant);
    expect(button.dataset.slot).toBe(slot);
  });

  it.each(["row", "row-medium", "row-large"] as const)(
    "has its name, detail and marks beside the picture as %s",
    (variant) => {
      const { button } = show(variant, { favorite: 1, rating: 4 }, true);
      expect(button.getAttribute("aria-label")).toBe(
        "clip.mp4, Favorites, Rated 4 of 5, Watch Later",
      );
      const picture = button.querySelector("img")!.parentElement!;
      expect(picture.querySelector("svg")).toBeNull();
      expect(picture.textContent).not.toContain("★");
      expect(button.querySelector("[data-watch-later]")).not.toBeNull();
      expect(button.querySelector(".lucide-heart")).not.toBeNull();
      expect(button.textContent).toContain("clip.mp4");
      expect(button.textContent).toContain("3 min left");
      expect(button.textContent).toContain("★4");
    },
  );

  it("leaves the duration out of the smallest row, whose picture is too small", () => {
    expect(show("row").button.textContent).not.toContain("1:05");
    cleanup();
    expect(show("row-medium").button.textContent).toContain("1:05");
  });

  it("opens with a tap, and its menu with a long press", () => {
    vi.useFakeTimers();
    const { button, onOpen, onMenu } = show("row");
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledOnce();
    fireEvent.pointerDown(button, { clientX: 5, clientY: 5, isPrimary: true });
    act(() => {
      vi.advanceTimersByTime(LONG_PRESS_MS);
    });
    expect(onMenu).toHaveBeenCalledOnce();
  });
});

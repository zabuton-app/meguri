import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { I18nProvider } from "@/i18n/I18nProvider";
import type { FileRow } from "@/ipc/types";
import { ResultList } from "../ResultList";
import { ResultGrid } from "../ResultGrid";
import { ResultTable } from "../ResultTable";

const file = (id: number, over: Partial<FileRow> = {}): FileRow => ({
  id,
  workspaceId: "a",
  relPath: `dir/sub/file${id}.mp4`,
  kind: "video",
  ext: "mp4",
  size: 2 * 1024 * 1024,
  width: 1920,
  height: 1080,
  duration: 65,
  rating: 0,
  favorite: 0,
  thumbStatus: "done",
  hasThumb: 1,
  capturedAt: null,
  btime: null,
  addedAt: 0,
  lastAccessedAt: null,
  resumePosition: null,
  progress: null,
  ...over,
});
const many = (n: number) => Array.from({ length: n }, (_, i) => file(i + 1));

// The phone viewport: the virtualizer sizes its window from the scroll
// element, which happy-dom does not lay out.
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(360);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(360);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

type Props = Parameters<typeof ResultList>[0];
function props(over: Partial<Props> = {}): Props {
  return {
    files: many(3),
    onOpen: () => {},
    onEndReached: () => {},
    resetKey: "{}",
    ...over,
  };
}
const list = (p: Props) => (
  <I18nProvider>
    <ResultList {...p} />
  </I18nProvider>
);
const grid = (p: Props) => (
  <I18nProvider>
    <ResultGrid {...p} />
  </I18nProvider>
);

describe("results across workspaces", () => {
  it("builds thumbnails from each row's workspace", () => {
    render(
      list(
        props({
          files: [file(1, { workspaceId: "a" }), file(1, { workspaceId: "b" })],
        }),
      ),
    );
    const srcs = screen
      .getAllByRole("img")
      .map((img) => (img as HTMLImageElement).src);
    expect(srcs.some((s) => s.includes("/ws/a/thumb/1"))).toBe(true);
    expect(srcs.some((s) => s.includes("/ws/b/thumb/1"))).toBe(true);
  });

  it("opens a row with its own workspace", () => {
    const onOpen = vi.fn();
    render(list(props({ files: [file(1, { workspaceId: "b" })], onOpen })));
    fireEvent.click(screen.getAllByRole("button")[0]);
    expect(onOpen).toHaveBeenCalledWith({ workspaceId: "b", id: 1 });
  });
});

describe("ResultList", () => {
  it("renders a bounded number of rows for 2000 files", () => {
    render(list(props({ files: many(2000) })));
    const rows = screen.getAllByRole("button");
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThan(40);
  });

  it("shows stars and the heart for a rated favorite", () => {
    render(list(props({ files: [file(1, { rating: 3, favorite: 1 })] })));
    const row = screen.getByRole("button", { name: /^file1\.mp4/ });
    expect(row.textContent).toContain("dir/sub");
    expect(row.textContent).toContain("2.0 MB");
    const stars = row.querySelectorAll("svg.lucide-star");
    expect(stars).toHaveLength(5);
    const filled = [...stars].filter(
      (s) => s.getAttribute("fill") === "currentColor",
    );
    expect(filled).toHaveLength(3);
    expect(row.querySelector("svg.lucide-heart")).not.toBeNull();
  });

  it("names the favorite and the rating to assistive technology", () => {
    render(list(props({ files: [file(1, { rating: 3, favorite: 1 })] })));
    expect(
      screen.getByRole("button", {
        name: "file1.mp4, Favorites, Rated 3 of 5",
      }),
    ).toBeTruthy();
  });

  it("names the favorite and the rating on a grid tile too", () => {
    render(grid(props({ files: [file(1, { rating: 3, favorite: 1 })] })));
    expect(
      screen.getByRole("button", {
        name: "file1.mp4, Favorites, Rated 3 of 5",
      }),
    ).toBeTruthy();
  });

  it("has no heart for a file that is not a favorite", () => {
    render(list(props({ files: [file(1)] })));
    const row = screen.getByRole("button", { name: "file1.mp4" });
    expect(row.querySelector("svg.lucide-heart")).toBeNull();
  });

  it("shows the size of an image", () => {
    render(
      list(
        props({
          files: [file(1, { kind: "image", relPath: "p.jpg", duration: null })],
        }),
      ),
    );
    const row = screen.getByRole("button", { name: "p.jpg" });
    expect(row.textContent).toContain("1920×1080");
  });

  it("tapping a row opens the file", () => {
    const onOpen = vi.fn();
    render(list(props({ onOpen })));
    act(() => screen.getByRole("button", { name: "file2.mp4" }).click());
    expect(onOpen).toHaveBeenCalledWith({ workspaceId: "a", id: 2 });
  });

  it("calls onEndReached near the end", () => {
    const onEndReached = vi.fn();
    render(list(props({ files: many(10), onEndReached })));
    expect(onEndReached).toHaveBeenCalled();
  });

  it("does not call onEndReached at the top of a long list", () => {
    const onEndReached = vi.fn();
    render(list(props({ files: many(2000), onEndReached })));
    expect(onEndReached).not.toHaveBeenCalled();
  });

  it("scrolls to the top when resetKey changes", () => {
    const p = props({ files: many(2000) });
    const { container, rerender } = render(list(p));
    const scroller = container.firstElementChild as HTMLElement;
    scroller.scrollTop = 5000;
    rerender(list({ ...p, resetKey: '{"q":"cat"}' }));
    expect(scroller.scrollTop).toBe(0);
  });

  it("shows the no-results text for an empty list", () => {
    render(list(props({ files: [] })));
    expect(screen.getByText("Nothing found.")).toBeTruthy();
  });
});

describe("ResultGrid", () => {
  it("grid tile shows ★4 and the duration", () => {
    render(grid(props({ files: [file(1, { rating: 4, favorite: 1 })] })));
    const tile = screen.getByRole("button", { name: /^file1\.mp4/ });
    expect(tile.textContent).toContain("★4");
    expect(tile.textContent).toContain("1:05");
    expect(tile.querySelector("svg.lucide-heart")).not.toBeNull();
  });

  // A theme's drop-shadow on an unpainted card falls from its text as well,
  // and the name showed twice.
  it("makes the painted thumbnail the card, without the file name", () => {
    render(
      <I18nProvider>
        <ResultGrid {...props({ files: [file(1)] })} columns="auto" />
      </I18nProvider>,
    );
    const tile = screen.getByRole("button", { name: /^file1\.mp4/ });
    const card = tile.querySelector<HTMLElement>('[data-slot="media-card"]')!;
    expect(tile.dataset.slot).toBeUndefined();
    expect(tile.textContent).toContain("file1.mp4");
    expect(card.textContent).not.toContain("file1.mp4");
    expect(card.className).toContain("bg-overlay");
  });

  it("renders three tiles per row and a bounded number of rows", () => {
    render(grid(props({ files: many(2000) })));
    const tiles = screen.getAllByRole("button");
    expect(tiles.length % 3).toBe(0);
    expect(tiles.length).toBeLessThan(120);
  });

  it("calls onEndReached near the end", () => {
    const onEndReached = vi.fn();
    render(grid(props({ files: many(10), onEndReached })));
    expect(onEndReached).toHaveBeenCalled();
  });

  it("shows the no-results text for an empty list", () => {
    render(grid(props({ files: [] })));
    expect(screen.getByText("Nothing found.")).toBeTruthy();
  });
  // A row's track is sized by its content unless pinned, so a portrait
  // thumbnail (its intrinsic height) made the whole row taller than the
  // square it was given and hid the names (#867). happy-dom does no layout,
  // so this pins the rule that keeps the track to the row's height.
  it("keeps every row's track to the row's height", () => {
    render(
      grid(props({ files: [file(1, { width: 1080, height: 1920 }), file(2)] })),
    );
    const tile = screen.getByRole("button", { name: /^file1\.mp4/ });
    expect(tile.parentElement?.style.gridTemplateRows).toBe("minmax(0, 1fr)");
  });
});

describe.each([
  ["list", ResultList],
  ["grid", ResultGrid],
  ["table", ResultTable],
])("the file menu and Watch Later in the %s", (_name, Results) => {
  const show = (over: Partial<Props>) =>
    render(
      <I18nProvider>
        <Results {...props(over)} />
      </I18nProvider>,
    );

  it("a long press asks for the menu and does not open the file", () => {
    vi.useFakeTimers();
    try {
      const onOpen = vi.fn();
      const onMenu = vi.fn();
      const files = many(2);
      show({ files, onOpen, onMenu });
      const result = screen.getByRole("button", { name: /file2/ });
      fireEvent.pointerDown(result, { button: 0 });
      act(() => {
        vi.advanceTimersByTime(500);
      });
      fireEvent.pointerUp(result);
      fireEvent.click(result);
      expect(onMenu).toHaveBeenCalledTimes(1);
      expect(onMenu).toHaveBeenCalledWith(files[1]);
      expect(onOpen).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("marks only the files in Watch Later", () => {
    show({
      files: many(2),
      watchLater: {
        id: "watch-later",
        has: (ws, id) => ws === "a" && id === 1,
      },
    });
    const queued = screen.getByRole("button", { name: /file1.*Watch Later/ });
    expect(queued.querySelector("[data-watch-later]")).toBeTruthy();
    const other = screen.getByRole("button", { name: /file2/ });
    expect(other.getAttribute("aria-label")).not.toContain("Watch Later");
    expect(other.querySelector("[data-watch-later]")).toBeNull();
  });
});

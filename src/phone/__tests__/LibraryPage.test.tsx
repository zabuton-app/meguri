import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { MutableRefObject } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider } from "@/i18n/I18nProvider";
import type { SearchQuery } from "@/ipc/types";
import type { SharedPeer } from "@shared/ipc/schema";
import { LibraryPage } from "../LibraryPage";
import { RemoteProvider } from "../remote/RemoteProvider";
import { AudioProvider } from "../player/AudioProvider";
import type { ResultsHandle } from "../neighbors";
import { App } from "../App";
import { selectedWorkspace } from "../bridge";

interface Call {
  channel: string;
  args: { query: SearchQuery & { cursor?: number } };
}
const state = vi.hoisted(
  (): { calls: Call[]; handler: (c: Call) => unknown } => ({
    calls: [],
    handler: () => undefined,
  }),
);
vi.hoisted(() => {
  (globalThis as unknown as { api: unknown }).api = {
    invoke: async (channel: string, args: Call["args"]) => {
      state.calls.push({ channel, args });
      return state.handler({ channel, args });
    },
    on: () => () => {},
  };
});

const row = (id: number, over: Record<string, unknown> = {}) => ({
  id,
  workspaceId: "a",
  relPath: `dir/file${id}.mp4`,
  kind: "video",
  duration: 65,
  thumbStatus: "done",
  hasThumb: 1,
  ...over,
});
const wsList = {
  workspaces: [{ id: "a", path: "/p", label: "Videos", active: false }],
  collections: [],
};

function stub(
  pages: Record<number, { items: unknown[]; nextCursor: unknown }>,
) {
  state.handler = ({ channel, args }) => {
    if (channel === "workspaces_list") return wsList;
    if (channel === "files_search") {
      const c = args.query.cursor ?? 0;
      return pages[c] ?? { items: [], nextCursor: null };
    }
    return undefined;
  };
}

const searches = () =>
  state.calls
    .filter((c) => c.channel === "files_search")
    .map((c) => c.args.query);

beforeEach(() => {
  // A phone: happy-dom's window is 1024 px, which is the tablet layout.
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  localStorage.clear();
  selectedWorkspace.set("a");
  history.replaceState(null, "", "/");
  state.calls = [];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("LibraryPage", () => {
  it("shows thumbnails from the host's media route", async () => {
    stub({ 0: { items: [row(7)], nextCursor: null } });
    render(<App />);
    const img = await screen.findByAltText<HTMLImageElement>("file7.mp4");
    expect(img.src.startsWith(`${location.origin}/ws/a/thumb/7`)).toBe(true);
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(screen.getByText("1:05")).toBeTruthy();
  });

  it("typing searches the workspace", async () => {
    stub({ 0: { items: [row(1)], nextCursor: null } });
    render(<App />);
    await screen.findByAltText("file1.mp4");
    fireEvent.change(screen.getByRole("searchbox"), {
      target: { value: "cat" },
    });
    await waitFor(() =>
      expect(searches().some((q) => q.q === "cat")).toBe(true),
    );
  });

  it("the kind chips filter", async () => {
    stub({ 0: { items: [row(1)], nextCursor: null } });
    render(<App />);
    await screen.findByAltText("file1.mp4");
    fireEvent.click(screen.getByRole("button", { name: "Image" }));
    await waitFor(() =>
      expect(searches().some((q) => q.kinds?.[0] === "image")).toBe(true),
    );
    expect(
      screen
        .getByRole("button", { name: "Image" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("shows a skeleton of the results while the first page loads", async () => {
    stub({});
    const base = state.handler;
    state.handler = (c) =>
      c.channel === "files_search" ? new Promise(() => {}) : base(c);
    const { container } = render(<App />);
    const status = await screen.findByRole("status");
    expect(status.getAttribute("aria-busy")).toBe("true");
    // The phone's default view is the list, then the grid's shape for the grid.
    expect(container.querySelector("[data-skeleton-row]")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Grid" }));
    expect(container.querySelector("[data-skeleton-grid]")).toBeTruthy();
    // The old line of text is gone; the label lives in the status only.
    expect(screen.getByText("Loading…").closest("[role=status]")).toBeTruthy();
  });

  it("a failed first page shows the failure, not the skeleton", async () => {
    stub({});
    const base = state.handler;
    state.handler = (c) =>
      c.channel === "files_search"
        ? Promise.reject(new Error("down"))
        : base(c);
    render(<App />);
    expect(
      await screen.findByRole("button", { name: "Retry" }, { timeout: 5000 }),
    ).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("shows an empty state", async () => {
    stub({});
    render(<App />);
    expect(await screen.findByText("Nothing found.")).toBeTruthy();
  });

  // One row is already near the end of the list, so its page asks for the next.
  it("the next page loads at the end of the list", async () => {
    stub({
      0: { items: [row(1)], nextCursor: 1 },
      1: { items: [row(2)], nextCursor: null },
    });
    render(<App />);
    await screen.findByAltText("file1.mp4");
    expect(await screen.findByAltText("file2.mp4")).toBeTruthy();
  });

  it("a failed next page keeps the loaded rows and retries only that page", async () => {
    let failNext = true;
    state.handler = ({ channel, args }) => {
      if (channel === "workspaces_list") return wsList;
      if (channel === "files_search") {
        const c = args.query.cursor ?? 0;
        if (c === 0) return { items: [row(1)], nextCursor: 1 };
        if (failNext) throw new Error("HTTP 503");
        return { items: [row(2)], nextCursor: null };
      }
      return undefined;
    };
    render(<App />);
    await screen.findByAltText("file1.mp4");
    const retry = await screen.findByRole(
      "button",
      { name: "Retry" },
      { timeout: 4000 },
    );
    // What was loaded stays on screen.
    expect(screen.getByAltText("file1.mp4")).toBeTruthy();
    const before = searches().length;
    failNext = false;
    fireEvent.click(retry);
    expect(await screen.findByAltText("file2.mp4")).toBeTruthy();
    expect(
      searches()
        .slice(before)
        .map((q) => q.cursor ?? 0),
    ).toEqual([1]);
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });

  it("tapping a thumbnail opens the file and the back button returns", async () => {
    stub({ 0: { items: [row(5)], nextCursor: null } });
    render(<App />);
    fireEvent.click(await screen.findByAltText("file5.mp4"));
    expect(location.search).toBe("?w=a&f=5");
    const back = await screen.findByRole("button", { name: "Back" });
    expect(back).toBeTruthy();
    fireEvent.click(back);
    await waitFor(() => expect(location.search).toBe(""));
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  });

  it("keeps the first item after more pages than the desktop cache holds", async () => {
    const pages: Record<number, { items: unknown[]; nextCursor: unknown }> = {};
    for (let i = 0; i < 7; i++)
      pages[i] = {
        items: [row(i + 1)],
        nextCursor: i < 6 ? i + 1 : null,
      };
    stub(pages);
    render(<App />);
    await screen.findByAltText("file7.mp4");
    expect(screen.getByAltText("file1.mp4")).toBeTruthy();
  });

  it("typing quickly sends one search with the final text", async () => {
    stub({ 0: { items: [row(1)], nextCursor: null } });
    render(<App />);
    await screen.findByAltText("file1.mp4");
    vi.useFakeTimers();
    try {
      const box = screen.getByRole("searchbox");
      for (const v of ["c", "ca", "cat"])
        fireEvent.change(box, { target: { value: v } });
      await act(() => vi.advanceTimersByTimeAsync(100));
      expect(searches().some((q) => q.q)).toBe(false);
      await act(() => vi.advanceTimersByTimeAsync(300));
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() =>
      expect(
        searches()
          .filter((q) => q.q)
          .map((q) => q.q),
      ).toEqual(["cat"]),
    );
  });

  // A hidden (display: none) scroll container loses its scroll position, so
  // the library stays laid out under the file and is only made inert.
  it("keeps the list laid out and its position while a file is open", async () => {
    stub({ 0: { items: [row(5)], nextCursor: null } });
    render(<App />);
    const thumb = await screen.findByAltText("file5.mp4");
    const scroller = thumb.closest<HTMLElement>(".overflow-y-auto")!;
    scroller.scrollTop = 300;
    fireEvent.click(thumb);
    await screen.findByRole("button", { name: "Back" });
    const library = scroller.closest<HTMLElement>("[data-library]")!;
    expect(library.hidden).toBe(false);
    expect(library.hasAttribute("inert")).toBe(true);
    expect(library.getAttribute("aria-hidden")).toBe("true");
    expect(scroller.isConnected).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Back" })).toBeNull(),
    );
    expect(library.hasAttribute("inert")).toBe(false);
    expect(library.hasAttribute("aria-hidden")).toBe(false);
    expect(scroller.scrollTop).toBe(300);
  });

  it("the phone's back button returns to the grid", async () => {
    stub({ 0: { items: [row(5)], nextCursor: null } });
    render(<App />);
    fireEvent.click(await screen.findByAltText("file5.mp4"));
    await screen.findByRole("button", { name: "Back" });
    history.replaceState(null, "", "/");
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Back" })).toBeNull(),
    );
  });

  it("a link with ?f= already in the URL opens that file", async () => {
    history.replaceState(null, "", "/?f=5");
    stub({ 0: { items: [row(5)], nextCursor: null } });
    render(<App />);
    expect(await screen.findByRole("button", { name: "Back" })).toBeTruthy();
  });

  it("the filters reach the search", async () => {
    stub({ 0: { items: [row(1)], nextCursor: null } });
    render(<App />);
    await screen.findByAltText("file1.mp4");
    fireEvent.click(screen.getByRole("button", { name: "Favorites" }));
    fireEvent.click(screen.getByRole("button", { name: "4 stars or more" }));
    await waitFor(() =>
      expect(
        searches().some((q) => q.favorite === true && q.ratingMin === 4),
      ).toBe(true),
    );
  });

  it("the view toggle switches and is remembered", async () => {
    stub({ 0: { items: [row(1)], nextCursor: null } });
    render(<App />);
    await screen.findByAltText("file1.mp4");
    expect(
      screen.getByRole("button", { name: "List" }).getAttribute("aria-pressed"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Grid" }));
    expect(localStorage.getItem("meguri-phone-view")).toBe("grid");
  });

  it("switching workspace resets the filters", async () => {
    const two = {
      workspaces: [
        { id: "a", path: "/p", label: "Videos", active: false },
        { id: "b", path: "/q", label: "Music", active: false },
      ],
      collections: [],
    };
    stub({ 0: { items: [row(1)], nextCursor: null } });
    const base = state.handler;
    state.handler = (c) => (c.channel === "workspaces_list" ? two : base(c));
    render(<App />);
    await screen.findByAltText("file1.mp4");
    fireEvent.click(screen.getByRole("button", { name: "Favorites" }));
    fireEvent.click(screen.getByRole("button", { name: "Switch workspace" }));
    fireEvent.click(await screen.findByRole("button", { name: /Music/ }));
    await screen.findByText("Music");
    expect(
      screen
        .getByRole("button", { name: "Favorites" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
  });

  describe("status bar", () => {
    function stubWithStats(nextPage: () => unknown) {
      state.handler = ({ channel, args }) => {
        if (channel === "workspaces_list") return wsList;
        if (channel === "workspace_stats")
          return { fileCount: 120, lastScanAt: null };
        if (channel === "files_search")
          return (args.query.cursor ?? 0) === 0
            ? { items: [row(1), row(2)], nextCursor: 2 }
            : nextPage();
        return undefined;
      };
    }
    const bar = () => screen.getByRole("contentinfo", { name: "Status bar" });

    it("shows the workspace's total as shown while nothing narrows it", async () => {
      stubWithStats(() => new Promise(() => {}));
      render(<App />);
      await screen.findByAltText("file1.mp4");
      await waitFor(() =>
        expect(bar().textContent).toContain("120 files in total"),
      );
      expect(bar().textContent).toContain("120 shown");
    });

    it("shows the loaded files, as a lower bound, once a filter narrows it", async () => {
      // The next page never answers, so more stay unloaded.
      stubWithStats(() => new Promise(() => {}));
      render(<App />);
      await screen.findByAltText("file1.mp4");
      fireEvent.click(screen.getByRole("button", { name: "Image" }));
      await waitFor(() => expect(bar().textContent).toContain("2+ shown"));
      expect(bar().textContent).toContain("120 files in total");
    });

    it("shows the exact count when every match is loaded", async () => {
      stubWithStats(() => ({ items: [], nextCursor: null }));
      render(<App />);
      await screen.findByAltText("file1.mp4");
      fireEvent.click(screen.getByRole("button", { name: "Image" }));
      await waitFor(() => expect(bar().textContent).toContain("2 shown"));
      expect(bar().textContent).not.toContain("2+ shown");
    });
  });
});

describe("LibraryPage resultsRef", () => {
  it("publishes its rows and loads more through resultsRef", async () => {
    // The list asks for the next page by itself, so hold it back until loadMore.
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    state.handler = async ({ channel, args }) => {
      if (channel === "workspaces_list") return wsList;
      if (channel !== "files_search") return undefined;
      if (args.query.cursor === 1) {
        await gate;
        return { items: [row(2)], nextCursor: null };
      }
      return { items: [row(1)], nextCursor: 1 };
    };
    const ref: MutableRefObject<ResultsHandle | null> = { current: null };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider>
          <LibraryPage
            workspaceId="a"
            label="Videos"
            onOpen={() => {}}
            resultsRef={ref}
          />
        </I18nProvider>
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(ref.current?.files.map((f) => f.id)).toEqual([1]),
    );
    expect(ref.current!.hasMore).toBe(true);
    const loading = ref.current!.loadMore();
    release();
    expect((await loading).map((f) => f.id)).toEqual([1, 2]);
    await waitFor(() => expect(ref.current?.hasMore).toBe(false));
  });
});

describe("the file menu", () => {
  const longPress = (el: HTMLElement) => fireEvent.contextMenu(el);
  const page = (peer?: SharedPeer) => {
    stub({ 0: { items: [row(1)], nextCursor: null } });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider>
          <AudioProvider>
            <RemoteProvider>
              <LibraryPage
                workspaceId="a"
                label="Videos"
                peer={peer}
                onOpen={() => {}}
              />
            </RemoteProvider>
          </AudioProvider>
        </I18nProvider>
      </QueryClientProvider>,
    );
    return screen.findByRole("button", { name: /file1/ });
  };

  it("opens on a long press and closes after an edit", async () => {
    longPress(await page());
    fireEvent.click(
      await screen.findByRole("button", { name: "Add to favorites" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(state.calls.some((c) => c.channel === "file_set_favorite")).toBe(
      true,
    );
  });

  it("closes on the phone's back button", async () => {
    const push = vi.spyOn(history, "pushState");
    longPress(await page());
    await screen.findByRole("dialog");
    expect(push).toHaveBeenCalledTimes(1);
    fireEvent.popState(window);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    push.mockRestore();
  });

  it("takes its history entry with it when closed another way", async () => {
    const back = vi.spyOn(history, "back").mockImplementation(() => {});
    longPress(await page());
    fireEvent.click(
      await screen.findByRole("button", { name: "Add to favorites" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(back).toHaveBeenCalledTimes(1);
    back.mockRestore();
  });

  it("does not open for another PC's file", async () => {
    longPress(
      await page({
        id: "3f2b8c1e-9a4d-4e6f-8b1a-2c3d4e5f6a7b",
        name: "study-pc",
        status: "online",
        allId: "remote:x",
        workspaces: [],
        collections: [],
      }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("the phone's sort", () => {
  const page = (workspaceId: string) => (
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider>
        <LibraryPage
          workspaceId={workspaceId}
          label="Videos"
          onOpen={() => {}}
        />
      </I18nProvider>
    </QueryClientProvider>
  );
  // The page's status bar asks for the workspace's count as well.
  const stubPage = () => {
    stub({ 0: { items: [row(1)], nextCursor: null } });
    const base = state.handler;
    state.handler = (c) =>
      c.channel === "workspace_stats"
        ? { fileCount: 1, lastScanAt: null }
        : base(c);
  };

  it("a picked sort and direction reach the search", async () => {
    stub({ 0: { items: [row(1)], nextCursor: null } });
    render(<App />);
    await screen.findByAltText("file1.mp4");
    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    // A sort starts in its usual direction, as on the desktop.
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    await waitFor(() =>
      expect(
        searches().some((q) => q.sort === "name" && q.sortDir === "asc"),
      ).toBe(true),
    );
    // The label names the direction it switches to, as on the desktop.
    fireEvent.click(screen.getByRole("button", { name: "Ascending" }));
    await waitFor(() =>
      expect(
        searches().some((q) => q.sort === "name" && q.sortDir === "desc"),
      ).toBe(true),
    );
    expect(screen.getByRole("button", { name: "Descending" })).toBeTruthy();
  });

  it("a collection opens in its own order", async () => {
    stubPage();
    render(page(`collection:11111111-1111-4111-8111-111111111111`));
    await waitFor(() =>
      expect(searches().some((q) => q.sort === "manual")).toBe(true),
    );
    // Its own order has no direction to reverse.
    const first = searches().find((q) => q.sort === "manual")!;
    expect(first.sortDir).toBeUndefined();
  });

  it("a workspace keeps its sort after the library opens again", async () => {
    stubPage();
    const first = render(page("a"));
    await waitFor(() => expect(searches().length).toBeGreaterThan(0));
    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    fireEvent.click(screen.getByRole("button", { name: "Rating" }));
    await waitFor(() =>
      expect(
        searches().some((q) => q.sort === "rating" && q.sortDir === "desc"),
      ).toBe(true),
    );
    first.unmount();
    const before = searches().length;
    render(page("a"));
    await waitFor(() => expect(searches().length).toBeGreaterThan(before));
    expect(searches()[before].sort).toBe("rating");
    expect(searches()[before].sortDir).toBe("desc");
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { focusManager } from "@tanstack/react-query";
import type { SearchQuery } from "@/ipc/types";
import { App } from "../App";
import { selectedWorkspace } from "../bridge";
import { LONG_PRESS_MS } from "../useLongPress";

type Call = { channel: string; args: unknown };

// As in App.test.tsx: the client captures window.api on import.
const state = vi.hoisted(
  (): {
    handler: (channel: string, args?: unknown) => unknown;
    calls: Call[];
  } => ({ handler: () => undefined, calls: [] }),
);
const stub = vi.hoisted(() => () => {
  (globalThis as unknown as { api: unknown }).api = {
    invoke: async (channel: string, args?: unknown) => {
      state.calls.push({ channel, args });
      return state.handler(channel, args);
    },
    on: () => () => {},
  };
});
vi.hoisted(() => stub());

const HOME = "__home__";
const ws = (id: string, label: string) => ({
  id,
  path: `/p/${id}`,
  label,
  active: false,
});
const row = (id: number, over: object = {}) => ({
  id,
  workspaceId: "a",
  relPath: `dir/file${id}.jpg`,
  kind: "image",
  ext: "jpg",
  size: 1,
  duration: null,
  rating: 0,
  favorite: 0,
  addedAt: 1_700_000_000,
  lastAccessedAt: 1_700_000_000,
  thumbStatus: "done",
  hasThumb: 1,
  ...over,
});
type Row = ReturnType<typeof row>;

// What the host answers; a test changes what it is about.
let host: {
  home: unknown;
  suggestions: Row[];
  continued: Row[];
  favorites: Row[];
  opened: Row[];
};
const fail = () => {
  throw new Error("HTTP 500");
};
const queryOf = (args: unknown) => (args as { query: SearchQuery }).query;
const searches = () =>
  state.calls
    .filter((c) => c.channel === "files_search")
    .map((c) => queryOf(c.args));

function serve(channel: string, args?: unknown): unknown {
  switch (channel) {
    case "home_get":
      return host.home;
    case "workspaces_list":
      return {
        workspaces: [
          ws("__all__", "All"),
          ws("a", "Videos"),
          ws("b", "Photos"),
        ],
        collections: [],
      };
    case "files_random":
      return host.suggestions;
    case "files_search": {
      const q = queryOf(args);
      return {
        items: q.inProgress
          ? host.continued
          : q.favorite
            ? host.favorites
            : q.sort === "accessed"
              ? host.opened
              : [],
        nextCursor: null,
      };
    }
    case "file_get": {
      const { id } = args as { id: number };
      const all = [
        ...host.suggestions,
        ...host.continued,
        ...host.favorites,
        ...host.opened,
      ];
      return {
        ...(all.find((f) => f.id === id) ?? row(id)),
        width: 1,
        height: 1,
        tags: [],
        bookmarks: [],
        note: "",
      };
    }
    default:
      return undefined;
  }
}

const TITLES = [
  "Suggestions",
  "Continue watching",
  "Favorites",
  "Recently opened",
];
const region = (name: string) => screen.findByRole("region", { name });
const card = async (module: string, id: number) =>
  within(await region(module)).findByRole("button", {
    name: new RegExp(`^file${id}\\.`),
  });

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  // The layout has no sizes here, and the views fill a width.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(374);
  stub();
  state.calls = [];
  state.handler = serve;
  host = {
    home: {
      show: true,
      startOnHome: false,
      resumePlayback: true,
      unreadable: [],
      layout: null,
      collections: [],
    },
    suggestions: [row(1), row(2)],
    continued: [row(11), row(12)],
    favorites: [row(21), row(22)],
    opened: [row(31), row(32)],
  };
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", "/");
  selectedWorkspace.set(HOME);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Home on a phone", () => {
  it("shows four modules, one below the other", async () => {
    render(<App />);
    await card("Recently opened", 31);
    expect(
      screen
        .getAllByRole("region")
        .flatMap((r) => r.querySelector("h2")?.textContent ?? []),
    ).toEqual(TITLES);
    await card("Suggestions", 1);
    await card("Continue watching", 11);
    await card("Favorites", 21);
  });

  it("fills the width of a tablet once it is turned, where it was scrolled to", async () => {
    const listeners = new Set<() => void>();
    const media = {
      matches: false,
      addEventListener: (_: string, l: () => void) => listeners.add(l),
      removeEventListener: (_: string, l: () => void) => listeners.delete(l),
    };
    vi.stubGlobal("matchMedia", () => media);
    host.suggestions = [1, 2, 3, 4, 5].map((id) => row(id));
    render(<App />);
    const wall = async () =>
      within(await region("Suggestions")).getAllByRole("button", {
        name: /^file/,
      });
    await card("Suggestions", 1);
    expect(await wall()).toHaveLength(3);
    const view = () =>
      document.querySelector<HTMLElement>("[data-slot=home-view]")!;
    view().scrollTop = 240;
    fireEvent.scroll(view());

    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(734);
    act(() => {
      media.matches = true;
      listeners.forEach((l) => l());
    });
    expect(await wall()).toHaveLength(5);
    expect(view().scrollTop).toBe(240);
  });

  it("does not list a file that was never opened as recently opened", async () => {
    host.opened = [row(31), row(32, { lastAccessedAt: null })];
    render(<App />);
    await card("Recently opened", 31);
    expect(screen.queryByRole("button", { name: /^file32\./ })).toBeNull();
  });

  it("asks for nothing the host refuses a phone", async () => {
    render(<App />);
    await card("Recently opened", 31);
    const called = state.calls.map((c) => c.channel);
    expect(called).not.toContain("scan_unreadable_workspaces");
    expect(called).not.toContain("smart_collections_list");
  });

  it("prefers a copy the host can read", async () => {
    host.home = { ...(host.home as object), unreadable: ["a"] };
    host.favorites = [
      row(21, { contentHash: "x" }),
      row(22, { contentHash: "x", workspaceId: "b" }),
    ];
    render(<App />);
    await card("Favorites", 22);
    expect(screen.queryByRole("button", { name: /^file21\./ })).toBeNull();
  });

  it("says so when a module is empty", async () => {
    host.favorites = [];
    render(<App />);
    expect(
      await within(await region("Favorites")).findByText("Nothing here yet"),
    ).toBeTruthy();
  });

  it("offers a retry for the module that failed, and keeps the others", async () => {
    let broken = true;
    state.handler = (channel, args) =>
      broken && channel === "files_search" && queryOf(args).favorite
        ? fail()
        : serve(channel, args);
    render(<App />);
    const retry = await within(await region("Favorites")).findByRole(
      "button",
      { name: "Retry" },
      { timeout: 3000 },
    );
    await card("Continue watching", 11);
    broken = false;
    fireEvent.click(retry);
    await card("Favorites", 21);
  });

  it("draws the suggestions again with the refresh button", async () => {
    render(<App />);
    await card("Suggestions", 1);
    host.suggestions = [row(3)];
    fireEvent.click(
      screen.getByRole("button", { name: "Refresh suggestions" }),
    );
    await card("Suggestions", 3);
  });

  it("opens the file menu with a long press, and back closes it", async () => {
    render(<App />);
    const target = await card("Favorites", 21);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.pointerDown(target, { button: 0, clientX: 5, clientY: 5 });
    act(() => void vi.advanceTimersByTime(LONG_PRESS_MS));
    vi.useRealTimers();
    expect(await screen.findByRole("dialog")).toBeTruthy();
    act(() => void window.dispatchEvent(new PopStateEvent("popstate")));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("offers a retry when Home's settings cannot be read", async () => {
    state.handler = (channel, args) =>
      channel === "home_get" ? fail() : serve(channel, args);
    render(<App />);
    const retry = await screen.findByRole(
      "button",
      { name: "Retry" },
      { timeout: 3000 },
    );
    state.handler = serve;
    fireEvent.click(retry);
    await region("Favorites");
  });

  it("still opens a library when Home's settings cannot be read", async () => {
    selectedWorkspace.set("a");
    state.handler = (channel, args) =>
      channel === "home_get" ? fail() : serve(channel, args);
    render(<App />);
    expect(await screen.findByText("Videos")).toBeTruthy();
  });

  it("goes to the picker once the desktop hides Home", async () => {
    render(<App />);
    await region("Favorites");
    host.home = { ...(host.home as object), show: false };
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    expect(await screen.findByText("Choose a workspace")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Home" })).toBeNull();
    focusManager.setFocused(undefined);
  });

  it("reads its searches again on return to the page, not the suggestions", async () => {
    render(<App />);
    await card("Recently opened", 31);
    await card("Suggestions", 1);
    const before = searches().length;
    host.opened = [row(33)];
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await card("Recently opened", 33);
    expect(searches().length).toBe(before + 3);
    expect(
      state.calls.filter((c) => c.channel === "files_random"),
    ).toHaveLength(1);
    focusManager.setFocused(undefined);
  });
});

const at = (clientX: number) => ({
  clientX,
  clientY: 300,
  pointerId: 1,
  isPrimary: true,
});
async function swipe(dx: number) {
  const el = document.querySelector("[data-library] ~ * [data-stage]")!;
  await act(async () => {
    fireEvent.pointerDown(el, at(300));
    fireEvent.pointerMove(el, at(300 + dx / 2));
    fireEvent.pointerMove(el, at(300 + dx));
    fireEvent.pointerUp(el, at(300 + dx));
  });
}
/** The open file's name, in its details. */
const openName = (name: string) =>
  screen.findByText(name, { selector: "[data-library] ~ * *" });
const openFile = () => document.querySelector("[data-stage]");

describe("a file opened from Home", () => {
  it("opens with a tap, and the back button returns to Home", async () => {
    render(<App />);
    fireEvent.click(await card("Favorites", 21));
    await openName("file21.jpg");
    expect(location.search).toBe("?w=a&f=21");
    act(() => history.back());
    await waitFor(() => expect(openFile()).toBeNull());
    await card("Favorites", 21);
    expect(selectedWorkspace.get()).toBe(HOME);
  });

  it("steps through the files of its module, and no further", async () => {
    render(<App />);
    fireEvent.click(await card("Favorites", 21));
    await openName("file21.jpg");
    await swipe(-200);
    await openName("file22.jpg");
    await swipe(-200);
    await openName("file22.jpg");
    expect(location.search).toBe("?w=a&f=22");
  });

  it("keeps to the files as they were when it was opened", async () => {
    render(<App />);
    fireEvent.click(await card("Recently opened", 31));
    await openName("file31.jpg");
    host.opened = [row(33), row(31)];
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    focusManager.setFocused(undefined);
    await waitFor(() =>
      expect(document.querySelector("[data-library]")?.innerHTML).toContain(
        "file33",
      ),
    );
    await swipe(-200);
    await openName("file32.jpg");
  });

  it("reads Home's searches again once it closes", async () => {
    render(<App />);
    fireEvent.click(await card("Recently opened", 31));
    await openName("file31.jpg");
    host.opened = [row(33)];
    act(() => history.back());
    await card("Recently opened", 33);
  });
});

const chip = () => screen.findByRole("button", { name: /^Remove / });
const seeAll = async (module: string) => {
  // Its files are there, so what follows is not the first search.
  await within(await region(module)).findAllByRole("button", {
    name: /^file/,
  });
  state.calls = [];
  fireEvent.click(
    within(await region(module)).getByRole("button", { name: "See all" }),
  );
};
const last = () => searches().at(-1);

describe("See all", () => {
  it("opens the library with the module's conditions and order", async () => {
    render(<App />);
    await seeAll("Continue watching");
    expect((await chip()).textContent).toBe("Continue watching");
    await screen.findByRole("button", { name: /^file11\./ });
    expect(last()).toMatchObject({
      inProgress: true,
      sort: "accessed",
      sortDir: "desc",
    });
  });

  it("adds what is picked to the conditions", async () => {
    render(<App />);
    await seeAll("Continue watching");
    await chip();
    fireEvent.click(screen.getByRole("button", { name: "Video" }));
    await waitFor(() =>
      expect(last()).toMatchObject({ inProgress: true, kinds: ["video"] }),
    );
    await chip();
  });

  it("takes another order, and does not keep it for the library", async () => {
    render(<App />);
    await seeAll("Favorites");
    await chip();
    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    await waitFor(() =>
      expect(last()).toMatchObject({ favorite: true, sort: "name" }),
    );
    expect(localStorage.getItem("meguri-phone-sort")).toBeNull();
  });

  it("returns to the library's own order without the chip, keeping the filters", async () => {
    render(<App />);
    await seeAll("Continue watching");
    fireEvent.click(await screen.findByRole("button", { name: "Video" }));
    fireEvent.click(await chip());
    await waitFor(() =>
      expect(last()).toMatchObject({ kinds: ["video"], sort: "added" }),
    );
    expect(last()).not.toHaveProperty("inProgress");
    expect(screen.queryByRole("button", { name: /^Remove / })).toBeNull();
  });

  it("goes back to Home where it was scrolled to", async () => {
    render(<App />);
    await region("Favorites");
    const view = () =>
      document.querySelector<HTMLElement>("[data-slot=home-view]")!;
    view().scrollTop = 240;
    fireEvent.scroll(view());
    await seeAll("Favorites");
    await chip();
    expect(view()).toBeNull();
    act(() => history.back());
    await region("Favorites");
    expect(view().scrollTop).toBe(240);
  });

  it("goes back from a file to See all, then to Home", async () => {
    render(<App />);
    await seeAll("Favorites");
    fireEvent.click(await screen.findByRole("button", { name: /^file21\./ }));
    await openName("file21.jpg");
    act(() => history.back());
    await waitFor(() => expect(openFile()).toBeNull());
    await chip();
    act(() => history.back());
    await region("Favorites");
  });

  describe("once it is left", () => {
    // A file of the library that is no favorite.
    beforeEach(() => {
      state.handler = (channel, args) => {
        if (channel === "files_search") {
          const q = queryOf(args);
          if (!q.inProgress && !q.favorite && q.sort !== "accessed")
            return {
              items: [row(41, { workspaceId: "b" })],
              nextCursor: null,
            };
        }
        return serve(channel, args);
      };
    });
    const noChip = () =>
      expect(screen.queryByRole("button", { name: /^Remove / })).toBeNull();
    const toPhotos = async () => {
      fireEvent.click(
        await screen.findByRole("button", { name: "Switch workspace" }),
      );
      fireEvent.click(await screen.findByRole("button", { name: "Photos" }));
      await screen.findByRole("button", { name: /^file41\./ });
    };
    const openAndBack = async (file: HTMLElement) => {
      fireEvent.click(file);
      await waitFor(() => expect(openFile()).not.toBeNull());
      act(() => history.back());
      await waitFor(() => expect(openFile()).toBeNull());
    };

    it("stays away from the workspace switched to", async () => {
      render(<App />);
      await seeAll("Favorites");
      await chip();
      await toPhotos();
      await openAndBack(screen.getByRole("button", { name: /^file41\./ }));
      await screen.findByRole("button", { name: /^file41\./ });
      noChip();
    });

    it("stays away from that workspace with the browser's forward too", async () => {
      render(<App />);
      await seeAll("Favorites");
      await chip();
      act(() => history.back());
      await region("Favorites");
      await toPhotos();
      act(() => history.forward());
      await waitFor(() =>
        expect(history.state).toEqual({ seeAll: "favorites" }),
      );
      await screen.findByRole("button", { name: /^file41\./ });
      noChip();
    });

    it("stays away from Home after the tab is loaded again", async () => {
      render(<App />);
      await seeAll("Favorites");
      await chip();
      cleanup();
      render(<App />);
      await openAndBack(await card("Favorites", 21));
      await card("Favorites", 21);
      noChip();
    });

    it("stays away from Home picked on a tablet's rail", async () => {
      vi.stubGlobal("matchMedia", () => ({
        matches: true,
        addEventListener: () => {},
        removeEventListener: () => {},
      }));
      render(<App />);
      await seeAll("Favorites");
      await chip();
      fireEvent.click(
        within(screen.getByRole("navigation")).getByRole("button", {
          name: "Home",
        }),
      );
      await openAndBack(await card("Favorites", 21));
      await card("Favorites", 21);
      noChip();
    });
  });

  it("is not offered for the suggestions", async () => {
    render(<App />);
    expect(
      within(await region("Suggestions")).queryByRole("button", {
        name: "See all",
      }),
    ).toBeNull();
  });
});

describe("where a file starts", () => {
  const video = (id: number, over: object = {}) =>
    row(id, {
      relPath: `dir/file${id}.mp4`,
      kind: "video",
      ext: "mp4",
      codec: "h264",
      duration: 600,
      resumePosition: 90,
      ...over,
    });
  const audio = (id: number) =>
    video(id, { relPath: `dir/file${id}.mp3`, kind: "audio", ext: "mp3" });
  /** Where the element is once its file has loaded. */
  const startOf = async (tag: "video" | "audio") => {
    const el = await waitFor(() => {
      const found = document.querySelector<HTMLMediaElement>(tag);
      if (!found) throw new Error(`no ${tag}`);
      return found;
    });
    act(() => void fireEvent.loadedMetadata(el));
    return el.currentTime;
  };

  beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    host.continued = [video(11), video(12, { resumePosition: 200 })];
  });

  it("is where it was left, from Continue watching, and for the next one", async () => {
    render(<App />);
    fireEvent.click(await card("Continue watching", 11));
    await openName("file11.mp4");
    expect(await startOf("video")).toBe(90);
    await swipe(-200);
    await openName("file12.mp4");
    expect(await startOf("video")).toBe(200);
  });

  it("is where it was left from its See all too", async () => {
    render(<App />);
    await seeAll("Continue watching");
    await chip();
    fireEvent.click(await screen.findByRole("button", { name: /^file11\./ }));
    await openName("file11.mp4");
    expect(await startOf("video")).toBe(90);
  });

  // Playing it from the start would overwrite where it was left on the PC.
  it("is where it was left from another module too", async () => {
    host.favorites = [video(11)];
    render(<App />);
    fireEvent.click(await card("Favorites", 11));
    await openName("file11.mp4");
    expect(await startOf("video")).toBe(90);
  });

  it("is the beginning with Resume playback off on the desktop", async () => {
    host.home = { ...(host.home as object), resumePlayback: false };
    render(<App />);
    fireEvent.click(await card("Continue watching", 11));
    await openName("file11.mp4");
    expect(await startOf("video")).toBe(0);
  });

  it("does not take back a track that is already loaded", async () => {
    host.continued = [audio(11)];
    render(<App />);
    fireEvent.click(await card("Continue watching", 11));
    await openName("file11.mp3");
    expect(await startOf("audio")).toBe(90);
    const el = document.querySelector("audio")!;
    el.currentTime = 300;
    act(() => history.back());
    await waitFor(() => expect(openFile()).toBeNull());
    fireEvent.click(await card("Continue watching", 11));
    await openName("file11.mp3");
    expect(document.querySelector("audio")).toBe(el);
    expect(el.currentTime).toBe(300);
  });
});

describe("starting on Home", () => {
  const start = (over: object = {}) => {
    host.home = { ...(host.home as object), startOnHome: true, ...over };
  };
  beforeEach(() => selectedWorkspace.set("a"));
  const library = () => screen.findByRole("searchbox");

  it("opens Home on a new visit, whatever was open before", async () => {
    start();
    render(<App />);
    await region("Favorites");
    expect(selectedWorkspace.get()).toBe(HOME);
  });

  it("opens what was open before when the tab is loaded again", async () => {
    start();
    render(<App />);
    await region("Favorites");
    cleanup();
    selectedWorkspace.set("a");
    render(<App />);
    await library();
    expect(selectedWorkspace.get()).toBe("a");
  });

  it("opens the file of a link, and Home is not under it", async () => {
    start();
    history.replaceState(null, "", "/?w=a&f=21");
    render(<App />);
    await openName("file21.jpg");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await library();
    expect(selectedWorkspace.get()).toBe("a");
  });

  it("opens what was open before while it is off", async () => {
    start({ startOnHome: false });
    render(<App />);
    await library();
    expect(selectedWorkspace.get()).toBe("a");
  });

  it("opens what was open before when Home is not shown", async () => {
    start({ show: false });
    render(<App />);
    await library();
    expect(selectedWorkspace.get()).toBe("a");
  });

  it("opens what was open before when the settings cannot be read", async () => {
    state.handler = (channel, args) =>
      channel === "home_get" ? fail() : serve(channel, args);
    render(<App />);
    await library();
    expect(selectedWorkspace.get()).toBe("a");
  });
});

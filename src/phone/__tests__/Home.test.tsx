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
        ...all.find((f) => f.id === id),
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

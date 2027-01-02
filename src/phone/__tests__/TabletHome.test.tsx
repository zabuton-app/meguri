// Home on a tablet: the modules arranged on the desktop.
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
import type { HomeModule, SearchQuery } from "@/ipc/types";
import { App } from "../App";
import { selectedWorkspace } from "../bridge";

// As in App.test.tsx: the client captures window.api on import.
const state = vi.hoisted(
  (): { handler: (channel: string, args?: unknown) => unknown } => ({
    handler: () => undefined,
  }),
);
const stub = vi.hoisted(() => () => {
  (globalThis as unknown as { api: unknown }).api = {
    invoke: async (channel: string, args?: unknown) =>
      state.handler(channel, args),
    on: () => () => {},
  };
});
vi.hoisted(() => stub());

const row = (id: number, over: object = {}) => ({
  id,
  workspaceId: "a",
  relPath: `dir/file${id}.mp4`,
  kind: "video",
  ext: "mp4",
  size: 1,
  duration: 300,
  resumePosition: 42,
  rating: 0,
  favorite: 0,
  addedAt: 1_700_000_000,
  lastAccessedAt: 1_700_000_000,
  thumbStatus: "done",
  hasThumb: 1,
  ...over,
});
const module = (
  query: HomeModule["query"],
  place: Partial<HomeModule> = {},
): HomeModule => ({
  id: query,
  query,
  view: "grid",
  x: 0,
  y: 0,
  w: 4,
  h: 1,
  ...place,
});
const collection = (query: SearchQuery, id = "x") => ({
  id,
  name: "Trips",
  query,
});

let home: {
  show: boolean;
  startOnHome: boolean;
  resumePlayback: boolean;
  unreadable: string[];
  layout: HomeModule[] | null;
  collections: ReturnType<typeof collection>[];
};
let searches: SearchQuery[];
let wide: boolean;
let turns: Set<() => void>;
let width: number;
let observers: (() => void)[];

beforeEach(() => {
  stub();
  searches = [];
  wide = true;
  width = 1100;
  observers = [];
  home = {
    show: true,
    startOnHome: false,
    resumePlayback: true,
    unreadable: [],
    layout: null,
    collections: [],
  };
  state.handler = (channel, args) => {
    switch (channel) {
      case "home_get":
        return home;
      case "workspaces_list":
        return {
          workspaces: ["__all__", "a", "b"].map((id) => ({
            id,
            path: `/p/${id}`,
            label: id,
            active: false,
          })),
          collections: [],
        };
      case "files_random":
        return [row(1), row(2)];
      case "files_search":
        searches.push((args as { query: SearchQuery }).query);
        return { items: [row(11), row(12)], nextCursor: null };
      case "file_get":
        return {
          ...row((args as { id: number }).id),
          width: 1,
          height: 1,
          tags: [],
          bookmarks: [],
          note: "",
        };
      default:
        return undefined;
    }
  };
  turns = new Set();
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return wide;
    },
    addEventListener: (_: string, l: () => void) => turns.add(l),
    removeEventListener: (_: string, l: () => void) => turns.delete(l),
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        observers.push(callback);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
    () => width,
  );
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", "/");
  selectedWorkspace.set("__home__");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const region = (name: string) => screen.findByRole("region", { name });
const files = async (name: string) =>
  within(await region(name)).findAllByRole("button", { name: /^file/ });
const titles = () =>
  screen
    .getAllByRole("region")
    .flatMap((r) => r.querySelector("h2")?.textContent ?? []);
const placeOf = (el: HTMLElement) => [el.style.gridColumn, el.style.gridRow];

describe("Home on a tablet", () => {
  it("is the desktop's first layout while that was never changed", async () => {
    render(<App />);
    await files("Recently opened");
    expect(titles()).toEqual([
      "Suggestions",
      "Continue watching",
      "Favorites",
      "Recently opened",
    ]);
    expect(placeOf(await region("Suggestions"))).toEqual([
      "1 / span 4",
      "1 / span 2",
    ]);
    expect(placeOf(await region("Favorites"))).toEqual([
      "3 / span 2",
      "3 / span 1",
    ]);
  });

  it("closes a gap above a module, as the desktop does", async () => {
    home.layout = [
      module("favorites"),
      module("added", { x: 1, y: 3, w: 2, h: 3 }),
    ];
    render(<App />);
    await files("Recently added");
    expect(placeOf(await region("Recently added"))).toEqual([
      "2 / span 2",
      "2 / span 3",
    ]);
  });

  it("is one column in reading order where there is no room for more", async () => {
    width = 700;
    home.layout = [
      module("added", { x: 2, w: 2 }),
      module("favorites", { w: 2 }),
    ];
    render(<App />);
    await files("Recently added");
    expect(titles()).toEqual(["Favorites", "Recently added"]);
    expect(placeOf(await region("Recently added"))).toEqual(["", ""]);
  });

  it("is not the layout on a phone", async () => {
    wide = false;
    width = 374;
    home.layout = [module("added")];
    render(<App />);
    await files("Recently opened");
    expect(titles()).toEqual([
      "Suggestions",
      "Continue watching",
      "Favorites",
      "Recently opened",
    ]);
  });

  it.each(["list", "list-medium", "list-large"] as const)(
    "lists the files of a %s",
    async (view) => {
      home.layout = [module("music", { view })];
      render(<App />);
      const [first] = await files("Recently opened music");
      expect(first.dataset.slot).toBe("media-row");
    },
  );

  it("shows a smart collection under its name", async () => {
    home.layout = [module("saved:x")];
    home.collections = [collection({ q: "sea", kinds: ["video"] })];
    render(<App />);
    await files("Trips");
    expect(searches).toHaveLength(1);
    expect(searches[0]).toMatchObject({ q: "sea", kinds: ["video"] });
  });

  it("says so when a smart collection is gone, and searches for nothing", async () => {
    home.layout = [module("saved:x")];
    render(<App />);
    const gone = await region("Deleted smart collection");
    within(gone).getByText("This smart collection is no longer available");
    expect(within(gone).queryByRole("button")).toBeNull();
    expect(searches).toEqual([]);
  });

  it("says so when the desktop's Home has no modules", async () => {
    home.layout = [];
    render(<App />);
    await screen.findByText("There is nothing on Home yet.");
  });

  it("keeps the modules and their files as it is turned", async () => {
    home.layout = [
      module("favorites", { w: 2 }),
      module("added", { x: 2, w: 2 }),
    ];
    render(<App />);
    await files("Recently added");
    const before = await region("Recently added");
    expect(placeOf(before)[0]).toBe("3 / span 2");
    const asked = searches.length;
    width = 700;
    act(() => observers.forEach((measure) => measure()));
    expect(placeOf(before)[0]).toBe("");
    expect(await region("Recently added")).toBe(before);
    expect(await files("Recently added")).toHaveLength(2);
    expect(searches).toHaveLength(asked);
  });

  it("changes to the phone's modules and back, with their files", async () => {
    const turn = (to: boolean) =>
      act(() => {
        wide = to;
        turns.forEach((l) => l());
      });
    home.layout = [
      module("favorites", { w: 2 }),
      module("added", { x: 2, w: 1 }),
    ];
    render(<App />);
    await files("Favorites");
    turn(false);
    await files("Suggestions");
    expect(screen.queryByRole("region", { name: "Recently added" })).toBeNull();
    expect(await files("Favorites")).toHaveLength(2);
    turn(true);
    expect(placeOf(await region("Recently added"))[0]).toBe("3 / span 1");
    expect(await files("Favorites")).toHaveLength(2);
    expect(screen.queryByRole("region", { name: "Suggestions" })).toBeNull();
  });
});

describe("See all of a smart collection", () => {
  const open = async (query: SearchQuery) => {
    home.layout = [module("saved:x")];
    home.collections = [collection(query)];
    render(<App />);
    await files("Trips");
    searches = [];
    fireEvent.click(
      within(await region("Trips")).getByRole("button", { name: "See all" }),
    );
    return screen.findByRole("button", { name: "Remove Trips" });
  };
  const last = () => searches.at(-1);

  it("opens the library with its conditions, under its name", async () => {
    const chip = await open({ q: "sea", kinds: ["video"] });
    expect(chip.textContent).toBe("Trips");
    await waitFor(() =>
      expect(last()).toMatchObject({ q: "sea", kinds: ["video"] }),
    );
  });

  it("gives way to what is typed, and comes back without it", async () => {
    await open({ q: "sea" });
    const field = screen.getByPlaceholderText("Search files");
    fireEvent.change(field, { target: { value: "hill" } });
    await waitFor(() => expect(last()).toMatchObject({ q: "hill" }));
    searches = [];
    fireEvent.change(field, { target: { value: "" } });
    await waitFor(() =>
      expect(
        document.querySelectorAll('[data-slot^="media-"]').length,
      ).toBeGreaterThan(0),
    );
    // Cached, or searched for again: never without its own text.
    await waitFor(() => expect(last()?.q ?? "sea").toBe("sea"));
  });

  it("keeps the module's order when it was saved without one", async () => {
    localStorage.setItem(
      "meguri-phone-sort",
      JSON.stringify({ __all__: { sort: "name", dir: "asc" } }),
    );
    await open({ q: "sea" });
    await waitFor(() => expect(last()).toMatchObject({ sort: "added" }));
    expect(searches.every((q) => q.sort === "added")).toBe(true);
  });

  // The desktop saves an order picked from its menu without a direction.
  it("shows the direction its order has by default, and reverses it at once", async () => {
    await open({ sort: "rating" });
    fireEvent.click(screen.getByRole("button", { name: /^Sort/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Descending" }));
    await waitFor(() =>
      expect(last()).toMatchObject({ sort: "rating", sortDir: "asc" }),
    );
  });

  it("returns to Home when it is deleted on the desktop", async () => {
    await open({ q: "sea" });
    home = { ...home, collections: [] };
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    focusManager.setFocused(undefined);
    await region("Deleted smart collection");
    expect(screen.queryByRole("button", { name: "Remove Trips" })).toBeNull();
    // Back on the entry of Home itself: the next Back is not spent on nothing.
    await waitFor(() => expect(history.state).toBeNull());
  });

  it("goes back no further when its module is removed under an open file", async () => {
    await open({ q: "sea" });
    fireEvent.click(await screen.findByRole("button", { name: /^file11\./ }));
    await waitFor(() => expect(location.search).toContain("f=11"));
    home = { ...home, layout: [], collections: [] };
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    focusManager.setFocused(undefined);
    await screen.findByText("There is nothing on Home yet.");
    expect(location.search).toContain("f=11");
    act(() => history.back());
    await waitFor(() => expect(location.search).toBe(""));
    await waitFor(() => expect(history.state).toBeNull());
    screen.getByText("There is nothing on Home yet.");
  });

  it("keeps Discovery open over it, and goes once that closes", async () => {
    await open({ q: "sea" });
    const button = await screen.findByRole<HTMLButtonElement>("button", {
      name: "Discovery",
    });
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await screen.findByRole("dialog", { name: "Discovery" });
    home = { ...home, layout: [], collections: [] };
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    focusManager.setFocused(undefined);
    await screen.findByText("There is nothing on Home yet.");
    screen.getByRole("dialog", { name: "Discovery" });
    act(() => history.back());
    await waitFor(() => expect(history.state).toBeNull());
    expect(screen.queryByRole("dialog", { name: "Discovery" })).toBeNull();
    screen.getByText("There is nothing on Home yet.");
  });

  const startOf = async () => {
    const el = await waitFor(() => {
      const found = document.querySelector("video");
      if (!found) throw new Error("no video yet");
      return found;
    });
    act(() => void fireEvent.loadedMetadata(el));
    return el.currentTime;
  };

  it("starts its files where they were left, as its module does", async () => {
    await open({ inProgress: true });
    fireEvent.click(await screen.findByRole("button", { name: /^file11\./ }));
    expect(await startOf()).toBe(42);
    cleanup();
    history.replaceState(null, "", "/");
    render(<App />);
    fireEvent.click((await files("Trips"))[0]);
    expect(await startOf()).toBe(42);
  });
});

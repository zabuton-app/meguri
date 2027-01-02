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
import { I18nProvider } from "@/i18n/I18nProvider";
import type { FileRow } from "@/ipc/types";
import { App } from "../App";
import { selectedWorkspace } from "../bridge";
import { ResultTable } from "../ResultTable";

const state = vi.hoisted(
  (): { handler: (channel: string, args?: unknown) => unknown } => ({
    handler: () => undefined,
  }),
);
const stubApi = () => ({
  invoke: async (channel: string, args?: unknown) =>
    state.handler(channel, args),
  on: () => () => {},
  appGlyph: "巡",
});
vi.hoisted(() => {
  (globalThis as unknown as { api: unknown }).api = {
    invoke: async (channel: string, args?: unknown) =>
      state.handler(channel, args),
    on: () => () => {},
  };
});

const ws = (id: string, label: string) => ({
  id,
  path: `/p/${id}`,
  label,
  active: false,
});
function serve(workspaces: unknown[], file: unknown = null) {
  state.handler = (channel) => {
    if (channel === "workspaces_list") return { workspaces, collections: [] };
    if (channel === "file_get") return file;
    if (channel === "files_search") return { items: [], nextCursor: null };
    return null;
  };
}

// A media query the test can flip, standing in for rotating the tablet.
let mql: {
  matches: boolean;
  addEventListener: (t: string, l: () => void) => void;
  removeEventListener: (t: string, l: () => void) => void;
};
let listeners: Set<() => void>;
function setWide(wide: boolean) {
  act(() => {
    mql.matches = wide;
    listeners.forEach((l) => l());
  });
}

beforeEach(() => {
  (globalThis as unknown as { api: unknown }).api = stubApi();
  listeners = new Set();
  mql = {
    matches: true,
    addEventListener: (_, l) => listeners.add(l),
    removeEventListener: (_, l) => listeners.delete(l),
  };
  vi.stubGlobal("matchMedia", () => mql);
  localStorage.clear();
  selectedWorkspace.set(null);
  history.replaceState(null, "", "/");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("tablet layout", () => {
  it("shows the rail and no picker when wide", async () => {
    serve([ws("a", "Videos"), ws("b", "Photos")]);
    render(<App />);
    const rail = await screen.findByRole("navigation");
    expect(within(rail).getByText("巡")).toBeTruthy();
    expect(within(rail).getByRole("button", { name: "Photos" })).toBeTruthy();
    expect(screen.queryByText("Choose a workspace")).toBeNull();
  });

  it("keeps the rail, and its scroll position, across a switch", async () => {
    serve([ws("a", "Videos"), ws("b", "Photos")]);
    render(<App />);
    const rail = await screen.findByRole("navigation");
    fireEvent.click(within(rail).getByRole("button", { name: "Photos" }));
    await waitFor(() =>
      expect(
        within(rail)
          .getByRole("button", { name: "Photos" })
          .getAttribute("aria-current"),
      ).toBe("true"),
    );
    expect(screen.getByRole("navigation")).toBe(rail);
  });

  it("selects a workspace, not Watch Later, when none is selected", async () => {
    state.handler = (channel) => {
      if (channel === "workspaces_list")
        return {
          workspaces: [ws("a", "Videos")],
          collections: [
            {
              id: "watch-later",
              name: "x",
              active: false,
              items: [],
              createdAt: 0,
              updatedAt: 0,
              locked: true,
            },
          ],
        };
      if (channel === "files_search") return { items: [], nextCursor: null };
      return null;
    };
    render(<App />);
    await screen.findByRole("navigation");
    await waitFor(() => expect(selectedWorkspace.get()).toBe("a"));
  });

  it("selects the first shared workspace when none is selected", async () => {
    serve([ws("a", "Videos"), ws("b", "Photos")]);
    render(<App />);
    const tile = await screen.findByRole("button", { name: "Videos" });
    expect(tile.getAttribute("aria-current")).toBe("true");
    expect(selectedWorkspace.get()).toBe("a");
  });

  it("the rail shows Home first, and All opens when none is selected", async () => {
    serve([ws("__all__", "All"), ws("a", "Videos"), ws("b", "Photos")]);
    const answer = state.handler;
    state.handler = (channel, args) =>
      channel === "home_get"
        ? {
            show: true,
            startOnHome: false,
            resumePlayback: true,
            unreadable: [],
            layout: null,
            collections: [],
          }
        : answer(channel, args);
    render(<App />);
    const rail = await screen.findByRole("navigation");
    await within(rail).findByRole("button", { name: "Home" });
    const tiles = within(rail).getAllByRole("button");
    expect(tiles.map((tile) => tile.getAttribute("aria-label"))).toEqual([
      "Home",
      "All",
      "Videos",
      "Photos",
    ]);
    expect(tiles[0].querySelector("svg.lucide-house")).toBeTruthy();
    expect(selectedWorkspace.get()).toBe("__all__");
  });

  it("the rail shows All first", async () => {
    serve([ws("__all__", "All"), ws("a", "Videos"), ws("b", "Photos")]);
    render(<App />);
    const rail = await screen.findByRole("navigation");
    const tiles = await within(rail).findAllByRole("button");
    expect(tiles[0].getAttribute("aria-label")).toBe("All");
    expect(tiles[0].querySelector("svg.lucide-star")).toBeTruthy();
    expect(tiles[0].getAttribute("aria-current")).toBe("true");
  });

  it("shows nothingShared when nothing is shared", async () => {
    serve([]);
    render(<App />);
    const text = await screen.findByText(/Nothing is shared yet/);
    expect(text.closest("[data-panel]")).toBeTruthy();
  });

  it("rail has one tile when one workspace is shared", async () => {
    serve([ws("a", "Videos")]);
    render(<App />);
    const rail = await screen.findByRole("navigation");
    await within(rail).findByRole("button", { name: "Videos" });
    expect(within(rail).getAllByRole("button")).toHaveLength(1);
    // Nothing above the workspaces to separate them from.
    expect(rail.querySelectorAll("[data-rail-divider]")).toHaveLength(0);
  });

  const collection = (id: string, name: string) => ({
    id,
    name,
    active: false,
    items: [],
    createdAt: 0,
    updatedAt: 0,
    locked: id === "watch-later",
  });
  function serveLists(workspaces: unknown[], collections: unknown[]) {
    state.handler = (channel) => {
      if (channel === "workspaces_list") return { workspaces, collections };
      if (channel === "files_search") return { items: [], nextCursor: null };
      return null;
    };
  }

  it("the rail orders All, collections, a divider, then workspaces", async () => {
    serveLists(
      [ws("__all__", "All"), ws("a", "Videos"), ws("b", "Photos")],
      // Watch Later last, so the rail's own order is what puts it first.
      [
        collection("11111111-1111-4111-8111-111111111111", "Trips"),
        collection("watch-later", "x"),
      ],
    );
    render(<App />);
    const rail = await screen.findByRole("navigation");
    await within(rail).findByRole("button", { name: "Trips" });
    const tiles = within(rail).getAllByRole("button");
    expect(tiles.map((b) => b.getAttribute("aria-label"))).toEqual([
      "All",
      "Watch Later",
      "Trips",
      "Videos",
      "Photos",
    ]);
    const dividers = rail.querySelectorAll("[data-rail-divider]");
    expect(dividers).toHaveLength(1);
    const before = Node.DOCUMENT_POSITION_PRECEDING;
    const after = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(dividers[0].compareDocumentPosition(tiles[2]) & before).toBeTruthy();
    expect(dividers[0].compareDocumentPosition(tiles[3]) & after).toBeTruthy();
  });

  it("the rail has no divider without workspaces", async () => {
    serveLists([], [collection("watch-later", "x")]);
    render(<App />);
    const rail = await screen.findByRole("navigation");
    await within(rail).findByRole("button", { name: "Watch Later" });
    expect(rail.querySelectorAll("[data-rail-divider]")).toHaveLength(0);
  });

  it("the rail's tiles look like the desktop's", async () => {
    serve([ws("a", "Videos"), ws("b", "Photos")]);
    render(<App />);
    const selected = await screen.findByRole("button", { name: "Videos" });
    await waitFor(() =>
      expect(selected.getAttribute("aria-current")).toBe("true"),
    );
    expect(selected.className).toContain("bg-primary/15");
    expect(selected.className).not.toContain("text-primary-foreground");
    const idle = screen.getByRole("button", { name: "Photos" });
    expect(idle.className).toContain("text-muted");
  });

  it("a workspace tile without an emoji shows the desktop's initials", async () => {
    serve([ws("a", "Videos"), ws("b", "Photos")]);
    render(<App />);
    const tile = await screen.findByRole("button", { name: "Photos" });
    expect(tile.textContent).toBe("PH");
  });

  it("closes the file overlay with Escape or a tap on the backdrop", async () => {
    selectedWorkspace.set("a");
    serve([ws("a", "Videos")], {
      id: 7,
      workspaceId: "a",
      relPath: "trips/clip.mp4",
      kind: "image",
      ext: "jpg",
      size: 2048,
      width: 10,
      height: 10,
      duration: null,
      thumbStatus: "done",
      hasThumb: 1,
      tags: [],
      bookmarks: [],
      note: "",
    });
    history.replaceState(null, "", "/?f=7");
    const { container } = render(<App />);
    const name = await screen.findByText("clip.mp4");
    // A tap inside the panel keeps it open.
    fireEvent.click(name);
    expect(name.isConnected).toBe(true);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText("clip.mp4")).toBeNull();
    expect(location.search).toBe("");

    history.replaceState(null, "", "/?f=7");
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await screen.findByText("clip.mp4");
    fireEvent.click(container.querySelector(".bg-black\\/50")!);
    expect(screen.queryByText("clip.mp4")).toBeNull();
  });

  it("closes a sheet over the file with Escape, and the file with the next one", async () => {
    selectedWorkspace.set("a");
    serve([ws("a", "Videos")], {
      id: 7,
      workspaceId: "a",
      relPath: "trips/clip.mp4",
      kind: "video",
      ext: "mp4",
      codec: "h264",
      size: 2048,
      duration: 60,
      thumbStatus: "done",
      hasThumb: 1,
      tags: [],
      bookmarks: [],
      note: "",
    });
    history.replaceState(null, "", "/?f=7");
    render(<App />);
    await screen.findByText("clip.mp4");
    fireEvent.click(screen.getByRole("button", { name: /Playback speed/ }));
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Playback speed" }), {
      key: "Escape",
    });
    expect(screen.queryByRole("dialog", { name: "Playback speed" })).toBeNull();
    expect(screen.getByText("clip.mp4")).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText("clip.mp4")).toBeNull();
  });

  it("keeps an open file across a width change", async () => {
    selectedWorkspace.set("a");
    history.replaceState(null, "", "/?f=7");
    serve([ws("a", "Videos")], {
      id: 7,
      workspaceId: "a",
      relPath: "trips/clip.mp4",
      kind: "video",
      ext: "mp4",
      size: 2048,
      width: 1920,
      height: 1080,
      duration: 65,
      thumbStatus: "done",
      hasThumb: 1,
      tags: [],
      bookmarks: [],
      note: "",
    });
    const { container } = render(<App />);
    const name = await screen.findByText("clip.mp4");
    const video = container.querySelector("video");
    // Wide: a panel over a dimmed library.
    expect(name.closest("[data-panel]")).toBeTruthy();
    expect(container.querySelector(".bg-black\\/50")).toBeTruthy();

    setWide(false);
    expect(name.isConnected).toBe(true);
    expect(container.querySelector("video")).toBe(video);
    expect(container.querySelector(".bg-black\\/50")).toBeNull();

    setWide(true);
    expect(name.isConnected).toBe(true);
    expect(container.querySelector("video")).toBe(video);
  });
});

describe("stepping on the tablet", () => {
  // Videos, so the file has a seek bar.
  const detail = (id: number) => ({
    id,
    workspaceId: "a",
    relPath: `dir/file${id}.mp4`,
    kind: "video",
    ext: "mp4",
    size: 1,
    width: 1920,
    height: 1080,
    duration: 65,
    thumbStatus: "done",
    hasThumb: 1,
    tags: [],
    bookmarks: [],
    note: "",
  });
  beforeEach(() => {
    selectedWorkspace.set("a");
    state.handler = (channel, args) => {
      if (channel === "workspaces_list")
        return { workspaces: [ws("a", "Videos")], collections: [] };
      if (channel === "files_search")
        return { items: [file(1), file(2)], nextCursor: null };
      if (channel === "file_get") return detail((args as { id: number }).id);
      return null;
    };
  });
  // The open file's name in the dialog, not the library's row behind it.
  const inDialog = (name: string) =>
    screen.findByText(name, { selector: "[data-library] ~ * *" });
  // Opened from the list, which is how a file gets neighbors.
  async function openFirst() {
    history.pushState({ f: 1 }, "", "/?w=a&f=1");
    render(<App />);
    await inDialog("file1.mp4");
    // The library's rows have loaded behind the dialog.
    await screen.findAllByText("file2.mp4");
  }

  it("arrow keys step through the list while the file dialog is open", async () => {
    await openFirst();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    await inDialog("file2.mp4");
    expect(location.search).toBe("?w=a&f=2");
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    await inDialog("file1.mp4");
    expect(location.search).toBe("?w=a&f=1");
  });

  it("arrow keys on the seek bar do not change the file", async () => {
    await openFirst();
    fireEvent.keyDown(await screen.findByRole("slider"), {
      key: "ArrowRight",
    });
    await new Promise((r) => setTimeout(r, 50));
    expect(await inDialog("file1.mp4")).toBeTruthy();
    expect(location.search).toBe("?w=a&f=1");
  });
});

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

describe("ResultTable", () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(900);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(600);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(900);
  });

  it("table shows the header and — for a missing duration", () => {
    render(
      <I18nProvider>
        <ResultTable
          files={[
            file(1, { duration: null, kind: "image" }),
            file(2, { favorite: 1 }),
          ]}
          onOpen={() => {}}
          onEndReached={() => {}}
          resetKey="{}"
        />
      </I18nProvider>,
    );
    const table = screen.getByRole("table");
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((h) => h.textContent);
    expect(headers).toEqual(["Name", "Folder", "Rating", "Duration", "Size"]);
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3);
    const cells = within(rows[1]).getAllByRole("cell");
    expect(cells[0].textContent).toContain("file1.mp4");
    expect(cells[1].textContent).toBe("dir/sub");
    expect(cells[3].textContent).toBe("—");
    expect(cells[4].textContent).toBe("2.0 MB");
    expect(within(rows[2]).getAllByRole("cell")[3].textContent).toBe("1:05");
    expect(rows[2].querySelector("svg.lucide-heart")).toBeTruthy();
  });

  it("names the favorite and the rating to assistive technology", () => {
    render(
      <I18nProvider>
        <ResultTable
          files={[file(1, { rating: 4, favorite: 1 }), file(2)]}
          onOpen={() => {}}
          onEndReached={() => {}}
          resetKey="{}"
        />
      </I18nProvider>,
    );
    expect(
      screen.getByRole("button", { name: "file1.mp4, Favorites" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "file2.mp4" })).toBeTruthy();
    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(
      within(rows[1]).getAllByRole("cell")[2].getAttribute("aria-label"),
    ).toBe("Rated 4 of 5");
    expect(
      within(rows[2]).getAllByRole("cell")[2].getAttribute("aria-label"),
    ).toBeNull();
  });
});

describe("tablet collections", () => {
  it("the rail lists collections and switches to one", async () => {
    state.handler = (channel) => {
      if (channel === "workspaces_list")
        return {
          workspaces: [ws("a", "Videos")],
          collections: [
            {
              id: "watch-later",
              name: "x",
              active: false,
              items: [],
              createdAt: 0,
              updatedAt: 0,
              locked: true,
            },
          ],
        };
      if (channel === "files_search") return { items: [], nextCursor: null };
      return null;
    };
    render(<App />);
    const rail = await screen.findByRole("navigation");
    const tile = await within(rail).findByRole("button", {
      name: "Watch Later",
    });
    expect(tile.querySelector("svg.lucide-clock")).toBeTruthy();
    fireEvent.click(tile);
    expect(selectedWorkspace.get()).toBe("collection:watch-later");
    await waitFor(() =>
      expect(
        // The rail stays; its tile follows the new scope.
        within(screen.getByRole("navigation"))
          .getByRole("button", { name: "Watch Later" })
          .getAttribute("aria-current"),
      ).toBe("true"),
    );
    expect(
      within(screen.getByRole("navigation"))
        .getByRole("button", { name: "Watch Later" })
        .querySelector(".lucide-clock")!
        .getAttribute("class"),
    ).not.toContain("fill-current");
  });

  it("groups the digits of a collection's count in the tile's tooltip", async () => {
    state.handler = (channel) => {
      if (channel === "workspaces_list")
        return {
          workspaces: [ws("a", "Videos")],
          collections: [
            {
              id: "11111111-1111-4111-8111-111111111111",
              name: "Trip",
              active: false,
              items: Array.from({ length: 1234 }, (_, i) => ({
                workspaceId: "a",
                relPath: `f${i}.jpg`,
              })),
              createdAt: 0,
              updatedAt: 0,
              locked: false,
            },
          ],
        };
      if (channel === "files_search") return { items: [], nextCursor: null };
      return null;
    };
    render(<App />);
    const rail = await screen.findByRole("navigation");
    const tile = await within(rail).findByRole("button", { name: "Trip" });
    expect(tile.getAttribute("title")).toBe("Trip (1,234)");
  });
});

describe("other PCs in the tablet rail", () => {
  const peer = (over: Record<string, unknown> = {}) => ({
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    name: "Desk PC",
    status: "online",
    allId: "remote:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:__all__",
    workspaces: [
      {
        id: "remote:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:ab01",
        name: "Movies",
      },
    ],
    collections: [
      {
        id: "remote:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:collection:cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        name: "Trip",
        locked: false,
        count: 1,
      },
      {
        id: "remote:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:collection:watch-later",
        name: "Watch Later",
        locked: true,
        count: 3,
      },
    ],
    ...over,
  });
  function servePeers(peers: unknown[]) {
    state.handler = (channel) => {
      if (channel === "workspaces_list")
        return {
          workspaces: [ws("a", "Videos")],
          collections: [],
          activeId: null,
          peers,
        };
      if (channel === "files_search") return { items: [], nextCursor: null };
      return null;
    };
  }

  it("shows a group per PC after the host's entries, in the desktop's order", async () => {
    servePeers([
      peer(),
      peer({
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        name: "Laptop",
        allId: null,
      }),
    ]);
    render(<App />);
    const rail = await screen.findByRole("navigation");
    await waitFor(() =>
      expect(rail.querySelectorAll("[data-peer-group]")).toHaveLength(2),
    );
    const groups = rail.querySelectorAll("[data-peer-group]");
    const host = within(rail).getByRole("button", { name: "Videos" });
    expect(
      host.compareDocumentPosition(groups[0]) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const labels = within(groups[0] as HTMLElement)
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label"));
    expect(labels).toEqual([
      "Desk PC",
      "All on Desk PC",
      "Watch Later",
      "Trip",
      "Movies",
    ]);
    // The host's entry is still the one picked on its own.
    expect(selectedWorkspace.get()).toBe("a");
  });

  it("opening a PC's tile selects its remote ID", async () => {
    servePeers([peer()]);
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Movies" }));
    await waitFor(() =>
      expect(selectedWorkspace.get()).toBe(
        "remote:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:ab01",
      ),
    );
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
        "Desk PC › Movies",
      ),
    );
    expect(
      screen
        .getByRole("button", { name: "Movies" })
        .getAttribute("aria-current"),
    ).toBe("true");
  });

  it("collapsing a PC hides its tiles, and stays collapsed after a remount", async () => {
    servePeers([peer()]);
    render(<App />);
    const pill = await screen.findByRole("button", { name: "Desk PC" });
    expect(pill.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(pill);
    expect(screen.queryByRole("button", { name: "Movies" })).toBeNull();
    cleanup();
    render(<App />);
    const again = await screen.findByRole("button", { name: "Desk PC" });
    expect(again.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: "Movies" })).toBeNull();
    fireEvent.click(again);
    expect(await screen.findByRole("button", { name: "Movies" })).toBeTruthy();
  });

  it("does not pick a PC's entry when the host shares nothing", async () => {
    state.handler = (channel) => {
      if (channel === "workspaces_list")
        return {
          workspaces: [],
          collections: [],
          activeId: null,
          peers: [peer()],
        };
      return null;
    };
    render(<App />);
    expect(await screen.findByRole("button", { name: /Movies/ })).toBeTruthy();
    expect(selectedWorkspace.get()).toBeNull();
  });
});

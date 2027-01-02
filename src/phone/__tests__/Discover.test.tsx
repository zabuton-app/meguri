import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { focusManager } from "@tanstack/react-query";
import { resetShownForTest } from "@/routes/Discover/utils";
import { App } from "../App";
import { selectedWorkspace } from "../bridge";
import { SETTLE_MS } from "../discover/PhoneDiscover";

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

const WIDTH = 374;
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
  lastAccessedAt: null,
  thumbStatus: "done",
  hasThumb: 1,
  ...over,
});
const video = (id: number) =>
  row(id, {
    relPath: `dir/file${id}.mp4`,
    kind: "video",
    ext: "mp4",
    codec: "h264",
    duration: 600,
  });
type Row = ReturnType<typeof row>;
const rows = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => row(from + i));

/** What each draw answers with, in turn; then nothing. */
let draws: (Row[] | Error)[];
let play: MockInstance<HTMLMediaElement["play"]>;

function serve(channel: string, args?: unknown): unknown {
  switch (channel) {
    case "home_get":
      return {
        show: true,
        startOnHome: false,
        resumePlayback: true,
        unreadable: [],
        layout: null,
        collections: [],
      };
    case "workspaces_list":
      return {
        workspaces: [
          { id: "a", path: "/p/a", label: "Videos", active: false },
          { id: "b", path: "/p/b", label: "Photos", active: false },
        ],
        collections: [{ id: "watch-later", name: "Later", items: [] }],
      };
    case "files_search":
      return { items: [row(500), row(501)], nextCursor: null };
    case "files_random": {
      const next = draws.shift() ?? [];
      if (next instanceof Error) throw next;
      return next;
    }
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
      return null;
  }
}

const drawn = () =>
  state.calls
    .filter((c) => c.channel === "files_random")
    .map(
      (c) =>
        c.args as {
          query: Record<string, unknown>;
          shown: { fileId: number }[];
          order: string;
        },
    );
const feed = () => screen.queryByRole("dialog", { name: "Discovery" });
const slide = (id: number) =>
  screen.findByRole("heading", { name: new RegExp(`^file${id}\\.`) });
const openButton = (id: number) =>
  screen.getByRole("button", { name: new RegExp(`^file${id}\\.`) });
const fromLibrary = async () => {
  const button = await screen.findByRole<HTMLButtonElement>("button", {
    name: "Discovery",
  });
  // It waits for the list to have something to pick from.
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
};
/** Comes to rest on the file at `index`. */
const scrollTo = async (index: number) => {
  const el = feed()!.querySelector<HTMLElement>(".snap-x")!;
  el.scrollLeft = index * WIDTH;
  fireEvent.scroll(el);
  await act(() => new Promise((r) => setTimeout(r, SETTLE_MS + 20)));
};

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(WIDTH);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  stub();
  state.calls = [];
  state.handler = serve;
  draws = [rows(1, 20)];
  resetShownForTest();
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, "", "/");
  selectedWorkspace.set("a");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Discovery on a phone", () => {
  it("draws from what the library's filters leave, in an order of its own", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Image" }));
    await fromLibrary();
    await slide(1);
    expect(drawn()[0]).toMatchObject({
      query: { kinds: ["image"] },
      order: "forgotten",
    });
    expect(drawn()[0].query).not.toHaveProperty("sort");
  });

  it("has nothing to open on an empty list", async () => {
    state.handler = (channel, args) =>
      channel === "files_search"
        ? { items: [], nextCursor: null }
        : serve(channel, args);
    render(<App />);
    await screen.findByText("Nothing found.");
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Discovery" })
        .disabled,
    ).toBe(true);
  });

  it("opens from Home", async () => {
    selectedWorkspace.set("__home__");
    draws = [[row(900)], rows(1, 20)];
    render(<App />);
    await fromLibrary();
    await slide(1);
    act(() => history.back());
    await waitFor(() => expect(feed()).toBeNull());
    await screen.findByRole("region", { name: "Suggestions" });
  });

  it("draws more near the end, telling what was shown, and adds what is new", async () => {
    draws = [rows(1, 20), [row(20), row(21)]];
    render(<App />);
    await fromLibrary();
    await slide(1);
    expect(drawn()).toHaveLength(1);
    await scrollTo(16);
    await waitFor(() => expect(drawn()).toHaveLength(2));
    expect(drawn()[1].shown.map((s) => s.fileId)).toEqual([1, 17]);
    await scrollTo(20);
    await slide(21);
  });

  it("shows the files passed in a row of swipes, before it rests", async () => {
    render(<App />);
    await fromLibrary();
    await slide(1);
    const el = feed()!.querySelector<HTMLElement>(".snap-x")!;
    for (const index of [1, 2, 3]) {
      el.scrollLeft = index * WIDTH;
      fireEvent.scroll(el);
    }
    expect(openButton(4)).toBeTruthy();
    // Only its thumbnail: the picture waits for the feed to rest.
    expect(openButton(4).querySelector('img[src*="/media/"]')).toBeNull();
    await scrollTo(3);
    expect(openButton(4).querySelector('img[src*="/media/"]')).not.toBeNull();
  });

  it("stops once a draw holds all there is", async () => {
    draws = [[row(1), row(2)], [row(3)]];
    render(<App />);
    await fromLibrary();
    await slide(1);
    await scrollTo(1);
    await slide(2);
    expect(drawn()).toHaveLength(1);
  });

  it("goes on with repeats when a full draw has nothing new", async () => {
    draws = [rows(1, 20), rows(1, 20)];
    render(<App />);
    await fromLibrary();
    await slide(1);
    await scrollTo(16);
    await waitFor(() => expect(drawn()).toHaveLength(2));
    await scrollTo(20);
    await slide(1);
  });

  it("starts over when what Home stands for changes", async () => {
    let shared = ["a", "b"];
    state.handler = (channel, args) =>
      channel === "workspaces_list"
        ? {
            workspaces: (shared.length > 1
              ? ["__all__", ...shared]
              : shared
            ).map((id) => ({ id, path: "", label: id, active: false })),
            collections: [],
          }
        : serve(channel, args);
    selectedWorkspace.set("__home__");
    draws = [[row(900)], rows(1, 20), rows(31, 50)];
    render(<App />);
    await fromLibrary();
    await slide(1);
    await scrollTo(10);
    shared = ["a"];
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    focusManager.setFocused(undefined);
    await slide(31);
  });

  it("offers a retry when a later draw fails, and keeps the files", async () => {
    draws = [rows(1, 20), new Error("HTTP 503"), [row(21)]];
    render(<App />);
    await fromLibrary();
    await slide(1);
    await scrollTo(19);
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Retry" })).toBeNull(),
    );
    await scrollTo(20);
    await slide(21);
  });

  it("says so when there is nothing", async () => {
    draws = [];
    render(<App />);
    await fromLibrary();
    await screen.findByText("No media to recommend.");
  });

  it("starts another feed for another order, and remembers it", async () => {
    draws = [rows(1, 20), rows(31, 50)];
    render(<App />);
    await fromLibrary();
    await slide(1);
    fireEvent.change(screen.getByRole("combobox", { name: "Order" }), {
      target: { value: "random" },
    });
    await slide(31);
    expect(drawn()[1].order).toBe("random");
    expect(localStorage.getItem("meguri.discover.order")).toBe("random");
  });

  it("changes a favorite in place", async () => {
    render(<App />);
    await fromLibrary();
    await slide(1);
    fireEvent.click(
      screen.getAllByRole("button", { name: "Add to favorites" })[0],
    );
    await waitFor(() =>
      expect(
        screen.getAllByRole("button", { name: "Remove from favorites" }),
      ).toHaveLength(1),
    );
    expect(drawn()).toHaveLength(1);
  });

  it("opens a file over its place, without steps, and back returns there", async () => {
    render(<App />);
    await fromLibrary();
    await slide(1);
    await scrollTo(3);
    fireEvent.click(openButton(4));
    await screen.findByText("dir", { selector: "p" });
    expect(location.search).toBe("?w=a&f=4");
    expect(document.querySelector("[data-stage]")).toBeNull();
    expect(feed()).toBeNull(); // hidden, not gone
    act(() => history.back());
    await waitFor(() => expect(feed()).not.toBeNull());
    await slide(4);
    expect(drawn()).toHaveLength(1);
    act(() => history.back());
    await waitFor(() => expect(feed()).toBeNull());
    await screen.findByRole("searchbox");
  });

  it("shows the library after the tab is loaded again", async () => {
    render(<App />);
    await fromLibrary();
    await slide(1);
    cleanup();
    render(<App />);
    await screen.findByRole("searchbox");
    expect(feed()).toBeNull();
    expect(history.state).toBeNull();
  });
});

describe("a video in the feed", () => {
  const videos = () => [...feed()!.querySelectorAll("video")];
  beforeEach(() => {
    draws = [[video(1), video(2), video(3)]];
  });

  it("plays muted, only the one on screen", async () => {
    render(<App />);
    await fromLibrary();
    await slide(1);
    expect(videos().map((v) => [v.src.includes("/1"), v.muted])).toEqual([
      [true, true],
    ]);
    await scrollTo(1);
    expect(videos()).toHaveLength(1);
    expect(videos()[0].src).toContain("/2");
  });

  it("sounds once asked to, and for the next one too", async () => {
    render(<App />);
    await fromLibrary();
    await slide(1);
    fireEvent.click(screen.getByRole("button", { name: "Unmute" }));
    expect(videos()[0].muted).toBe(false);
    await scrollTo(1);
    expect(videos()[0].muted).toBe(false);
  });

  it("plays on without sound where the browser refuses it", async () => {
    render(<App />);
    await fromLibrary();
    await slide(1);
    fireEvent.click(screen.getByRole("button", { name: "Unmute" }));
    play.mockRejectedValueOnce(new DOMException("no tap", "NotAllowedError"));
    await scrollTo(1);
    await screen.findByRole("button", { name: "Unmute" });
    expect(videos()[0].muted).toBe(true);
  });

  it("pauses the audio that plays once it sounds", async () => {
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause");
    const song = row(7, {
      relPath: "dir/file7.mp3",
      kind: "audio",
      ext: "mp3",
    });
    draws = [[video(1), song, video(3)]];
    render(<App />);
    await fromLibrary();
    await slide(1);
    fireEvent.click(screen.getByRole("button", { name: "Unmute" }));
    await scrollTo(1);
    fireEvent.click(openButton(7));
    const audio = await waitFor(() => {
      const el = document.querySelector("audio");
      if (!el) throw new Error("no audio");
      return el;
    });
    act(() => history.back());
    await waitFor(() => expect(feed()).not.toBeNull());
    pause.mockClear();
    await scrollTo(2);
    expect(pause.mock.contexts).toContain(audio);
  });

  it("stops under an open file", async () => {
    render(<App />);
    await fromLibrary();
    await slide(1);
    const el = feed()!;
    fireEvent.click(openButton(1));
    await waitFor(() => expect(el.querySelector("video")).toBeNull());
  });

  describe("once opened", () => {
    /** Opens the one on screen, and says where it starts once loaded. */
    const startOf = async (tag: "video" | "audio") => {
      fireEvent.click(openButton(1));
      const el = await waitFor(() => {
        const found = [
          ...document.querySelectorAll<HTMLMediaElement>(tag),
        ].find((e) => e.src && !feed()?.contains(e));
        if (!found) throw new Error(`no ${tag}`);
        return found;
      });
      act(() => void fireEvent.loadedMetadata(el));
      return el.currentTime;
    };
    const serveFile = (file: Row) => {
      draws = [[file]];
      state.handler = (channel, args) =>
        channel === "file_get"
          ? { ...(serve(channel, args) as object), ...file }
          : serve(channel, args);
    };
    const left = { resumePosition: 300 };

    it("carries on from where the feed is, not where it was left", async () => {
      serveFile({ ...video(1), ...left });
      render(<App />);
      await fromLibrary();
      await slide(1);
      const el = videos()[0];
      el.currentTime = 42;
      fireEvent.timeUpdate(el);
      expect(await startOf("video")).toBe(42);
    });

    it("starts where it was left if the feed has not played it", async () => {
      serveFile({ ...video(1), ...left });
      render(<App />);
      await fromLibrary();
      await slide(1);
      expect(await startOf("video")).toBe(300);
    });

    it("starts audio where it was left", async () => {
      const over = { relPath: "dir/file1.mp3", kind: "audio", ext: "mp3" };
      serveFile({ ...video(1), ...over, ...left });
      render(<App />);
      await fromLibrary();
      await slide(1);
      expect(await startOf("audio")).toBe(300);
    });
  });
});

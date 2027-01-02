import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { FileRow } from "@/ipc/types";
import { I18nProvider } from "@/i18n/I18nProvider";
import { mediaSrcOf } from "@/lib/mediaSrc";
import { App } from "../App";
import { selectedWorkspace } from "../bridge";
import { FileView } from "../FileView";
import { AudioProvider } from "../player/AudioProvider";
import { RemoteProvider } from "../remote/RemoteProvider";
import type { StepDir } from "../neighbors";

const state = vi.hoisted(
  (): {
    calls: string[];
    args: unknown[];
    file: unknown;
    edit: Promise<null>;
    host: unknown;
    playback: unknown;
  } => ({
    calls: [],
    args: [],
    file: null,
    edit: Promise.resolve(null),
    host: null,
    playback: null,
  }),
);
const stubApi = vi.hoisted(() => {
  const api = {
    invoke: async (channel: string, args?: unknown) => {
      state.calls.push(channel);
      state.args.push(args);
      if (channel === "workspaces_list")
        return {
          workspaces: [{ id: "a", path: "/p", label: "V", active: false }],
          collections: [
            {
              id: "watch-later",
              name: "Watch Later",
              active: false,
              locked: true,
              items: [],
              createdAt: 0,
              updatedAt: 0,
            },
          ],
        };
      if (/^(collection_|file_set_)/.test(channel)) return state.edit;
      if (channel === "file_get") {
        if (state.file instanceof Error) throw state.file;
        return state.file;
      }
      if (channel === "host_get") return state.host;
      if (channel === "playback_command") return null;
      if (channel === "playback_get") return state.playback;
      return { items: [], nextCursor: null };
    },
    on: () => () => {},
  };
  (globalThis as unknown as { api: unknown }).api = api;
  return api;
});

const detail = (over: Record<string, unknown> = {}) => ({
  id: 5,
  workspaceId: "a",
  relPath: "trips/2024/clip.mp4",
  kind: "video",
  ext: "mp4",
  size: 2048,
  width: 1920,
  height: 1080,
  duration: 65,
  thumbStatus: "done",
  hasThumb: 1,
  tags: [{ id: 1, name: "beach", namespace: "", source: "user", score: null }],
  bookmarks: [],
  note: "line one\n<b>line two</b>",
  ...over,
});

beforeEach(() => {
  // A phone: happy-dom's window is 1024 px, which is the tablet layout.
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  localStorage.clear();
  selectedWorkspace.set("a");
  history.replaceState(null, "", "/?f=5");
  state.calls = [];
  state.args = [];
  state.file = detail();
  state.edit = Promise.resolve(null);
  state.host = { name: "LIVING-PC", playbackControl: false };
  state.playback = null;
  // Importing ../bridge replaced window.api with the real bridge; the
  // remote's calls read window.api when they are made.
  (globalThis as unknown as { api: unknown }).api = stubApi;
});
afterEach(cleanup);

describe("FileView", () => {
  it("the player uses the desktop media URL", async () => {
    const { container } = render(<App />);
    await screen.findByText("clip.mp4");
    const video = container.querySelector("video")!;
    expect(video.getAttribute("src")).toBe(mediaSrcOf(location.origin, "a", 5));
    expect(video.getAttribute("poster")).toBe(
      `${location.origin}/ws/a/thumb/5`,
    );
    expect(video.hasAttribute("controls")).toBe(false);
    expect(video.getAttribute("preload")).toBe("metadata");
    expect(video.hasAttribute("autoplay")).toBe(false);
  });

  it("restores an open file from ?w=&f= and uses that workspace", async () => {
    history.replaceState(null, "", "/?w=b&f=5");
    state.file = detail({ workspaceId: "b" });
    const { container } = render(<App />);
    await screen.findByText("clip.mp4");
    expect(state.args[state.calls.indexOf("file_get")]).toEqual({
      id: 5,
      workspaceId: "b",
    });
    const video = container.querySelector("video")!;
    expect(video.getAttribute("src")).toBe(mediaSrcOf(location.origin, "b", 5));
    expect(
      screen.getByRole("link", { name: /download/i }).getAttribute("href"),
    ).toBe(`${location.origin}/ws/b/download/5`);
  });

  it("an old ?f= link opens in the selected workspace", async () => {
    render(<App />);
    await screen.findByText("clip.mp4");
    expect(state.args[state.calls.indexOf("file_get")]).toEqual({
      id: 5,
      workspaceId: "a",
    });
  });

  it("a video with a known duration has a scene strip", async () => {
    render(<App />);
    await screen.findByText("clip.mp4");
    expect(screen.getByRole("list", { name: "Scenes" })).toBeTruthy();
  });

  it("no scene strip for a remuxed video without a duration, or for audio", async () => {
    state.file = detail({ relPath: "a.mkv", ext: "mkv", duration: null });
    const first = render(<App />);
    await screen.findByText("a.mkv");
    expect(screen.queryByRole("list", { name: "Scenes" })).toBeNull();
    first.unmount();

    state.file = detail({ relPath: "a.mp3", ext: "mp3", kind: "audio" });
    render(<App />);
    await screen.findByText("a.mp3");
    expect(screen.queryByRole("list", { name: "Scenes" })).toBeNull();
  });

  it.each([
    ["video", "clip.mp4"],
    ["audio", "clip.mp3"],
  ])(
    "keeps the %s error visible until playback starts",
    async (kind, relPath) => {
      state.file = detail({ kind, relPath });
      const { container } = render(<App />);
      await screen.findByText(relPath);
      const media = container.querySelector(kind)!;
      fireEvent.play(media);
      fireEvent.error(media);
      expect(screen.getByRole("alert").textContent).toBe(
        "Could not play this file.",
      );
      expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();

      fireEvent.play(media);
      expect(screen.getByRole("alert")).toBeTruthy();
      fireEvent.playing(media);
      expect(screen.queryByRole("alert")).toBeNull();
    },
  );

  it("an image is shown full width", async () => {
    state.file = detail({ kind: "image", relPath: "p.jpg", duration: null });
    render(<App />);
    const img = await screen.findByAltText<HTMLImageElement>("p.jpg");
    expect(img.src).toBe(mediaSrcOf(location.origin, "a", 5));
    expect(img.className).toContain("w-full");
    expect(img.className).toContain("object-contain");
  });

  it("shows the name, tags and note", async () => {
    render(<App />);
    expect(await screen.findByText("clip.mp4")).toBeTruthy();
    expect(screen.getByText("trips/2024")).toBeTruthy();
    expect(screen.getByText("beach")).toBeTruthy();
    // The note is text, never markup.
    const note = screen.getByText(/line one/);
    expect(note.textContent).toBe("line one\n<b>line two</b>");
    expect(note.querySelector("b")).toBeNull();
  });

  it.each([
    ["video", "clip.mp4"],
    ["audio", "clip.mp3"],
    ["image", "clip.jpg"],
  ])("offers a download for %s", async (kind, relPath) => {
    state.file = detail({ kind, relPath });
    render(<App />);
    await screen.findByText(relPath);
    const link = screen.getByRole("link", { name: "Download" });
    expect(link.getAttribute("href")).toBe(
      `${location.origin}/ws/a/download/5`,
    );
    expect(link.hasAttribute("download")).toBe(true);
  });

  it("the action line shows even when the file is not a favorite and unrated", async () => {
    state.file = detail({ favorite: 0, rating: 0 });
    render(<App />);
    await screen.findByText("clip.mp4");
    expect(screen.getByRole("link", { name: "Download" })).toBeTruthy();
    expect(screen.queryByRole("img", { name: "Favorites" })).toBeNull();
  });

  it("another PC's file has no edit buttons, only its rating and favorite", async () => {
    const workspaceId = "remote:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:ab01";
    state.file = detail({ workspaceId, favorite: 1, rating: 4 });
    renderView({ workspaceId });
    await screen.findByText("clip.mp4");
    expect(screen.getByRole("img", { name: "Favorites" })).toBeTruthy();
    const stars = screen.getByRole("img", { name: "Rated 4 of 5" });
    expect(stars.textContent).toBe("★★★★☆");
    // Rating and favorite are not controls; the buttons are the way back, the player and the scene tiles.
    const labels = screen
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label"))
      .filter((l) => !l?.startsWith("Go to"));
    expect(labels).toEqual([
      "Back",
      "Play",
      "Playback speed: 1×",
      "Fullscreen",
    ]);
  });

  it("adds the open file to Watch Later, favorites and rates it", async () => {
    state.file = detail({ favorite: 0, rating: 0 });
    renderView();
    const tap = async (name: string, channel: string, args: object) => {
      const button = await screen.findByRole("button", { name });
      await waitFor(() =>
        expect((button as HTMLButtonElement).disabled).toBe(false),
      );
      fireEvent.click(button);
      await waitFor(() => expect(state.calls).toContain(channel));
      expect(state.args[state.calls.indexOf(channel)]).toEqual({
        workspaceId: "a",
        id: 5,
        ...args,
      });
    };
    await tap("Add to Watch Later", "collection_add_file", {
      collectionId: "watch-later",
    });
    await tap("Add to favorites", "file_set_favorite", { favorite: true });
    await tap("3 stars", "file_set_rating", { rating: 3 });
  });

  describe("an edit to Watch Later while the file is open from its list", () => {
    const LIST = ["files_search", "collection:watch-later", {}];
    const openFromList = () => {
      const client = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });
      client.setQueryData(LIST, { pages: [], pageParams: [] });
      const { unmount } = renderView({}, client);
      const stale = () => client.getQueryState(LIST)?.isInvalidated;
      return { unmount, stale };
    };
    const edit = async () => {
      const button = await screen.findByRole("button", {
        name: "Add to Watch Later",
      });
      await waitFor(() =>
        expect((button as HTMLButtonElement).disabled).toBe(false),
      );
      fireEvent.click(button);
    };

    it("keeps the list, and so the neighbors, until the file closes", async () => {
      const { unmount, stale } = openFromList();
      await edit();
      await waitFor(() =>
        expect(
          state.calls.filter((c) => c === "workspaces_list").length,
        ).toBeGreaterThan(1),
      );
      expect(stale()).toBe(false);
      unmount();
      expect(stale()).toBe(true);
    });

    it("refreshes the list when the file closes before the host answers", async () => {
      let answer = () => {};
      state.edit = new Promise((resolve) => {
        answer = () => resolve(null);
      });
      const { unmount, stale } = openFromList();
      await edit();
      unmount();
      expect(stale()).toBe(false);
      answer();
      await waitFor(() => expect(stale()).toBe(true));
    });

    it("leaves the list alone when nothing was edited", async () => {
      const { unmount, stale } = openFromList();
      await screen.findByText("clip.mp4");
      unmount();
      expect(stale()).toBe(false);
    });
  });

  it("renders the media, info and tags panels", async () => {
    const { container } = render(<App />);
    await screen.findByText("clip.mp4");
    const layer = container.querySelector("video")!.closest("[data-panel]")!;
    expect(layer.className).toContain("overflow-hidden");
    expect(screen.getByText("clip.mp4").closest("[data-panel]")).not.toBe(
      layer,
    );
    const tags = screen.getByText("beach").closest("[data-panel]")!;
    expect(tags.textContent).toContain("line one");
    // The workspace name sits next to the way back, in the top bar.
    const bar = screen.getByRole("button", { name: "Back" }).parentElement!;
    expect(bar.textContent).toBe("V");
  });

  it.each([
    ["phone", false],
    ["tablet", true],
  ])(
    "the top bar stays at the top of the scrolling view, over its own background (%s)",
    async (_, wide) => {
      vi.stubGlobal("matchMedia", () => ({
        matches: wide,
        addEventListener: () => {},
        removeEventListener: () => {},
      }));
      render(<App />);
      await screen.findByText("clip.mp4");
      const bar = screen.getByRole("button", { name: "Back" }).parentElement!;
      expect(bar.className).toMatch(/\bsticky\b/);
      expect(bar.className).toMatch(/\btop-0\b/);
      // The view's background, whichever layout holds it, covers what scrolls under.
      expect(bar.className).toMatch(/\bbg-inherit\b/);
      // Every box up to the scroll element passes its background on.
      let el = bar.parentElement!;
      while (!/\boverflow-y-auto\b/.test(el.className)) {
        expect(el.className).toMatch(/\bbg-inherit\b/);
        el = el.parentElement!;
      }
      expect(el.className).toMatch(/\bbg-(chrome|bg)\b/);
      // Focus scrolled into view lands below the bar, not under it.
      expect(el.className).toMatch(/\bscroll-pt-14\b/);
    },
  );

  it("a file that no longer exists shows a message and a way back", async () => {
    state.file = null;
    render(<App />);
    expect(
      (await screen.findByText(/no longer exists/)).closest("[data-panel]"),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(location.search).toBe("");
  });

  it("a file that cannot be loaded offers a retry in a panel", async () => {
    state.file = new Error("HTTP 503");
    render(<App />);
    const alert = await screen.findByRole("alert", {}, { timeout: 3000 });
    expect(alert.closest("[data-panel]")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("offers to play a video on the PC where the PC allows it", async () => {
    state.host = { name: "LIVING-PC", playbackControl: true };
    state.playback = {
      seq: 1,
      file: { workspaceId: "a", fileId: 5, kind: "video" },
      title: "clip.mp4",
      playing: true,
      position: 0,
      at: 0,
      rate: 1,
      duration: 65,
      canSeek: true,
      hasPrevious: false,
      hasNext: false,
      volume: 1,
      muted: false,
      hidden: false,
    };
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Play on PC" }));
    await waitFor(() =>
      expect(state.args).toContainEqual({
        type: "play_file",
        file: { workspaceId: "a", fileId: 5 },
      }),
    );
    expect(
      await screen.findByRole("dialog", { name: "Controlling LIVING-PC" }),
    ).toBeTruthy();
  });

  it("does not offer it while the PC does not allow it, nor for an image", async () => {
    const { unmount } = render(<App />);
    await screen.findByText("clip.mp4");
    expect(screen.queryByRole("button", { name: "Play on PC" })).toBeNull();
    unmount();
    state.host = { name: "LIVING-PC", playbackControl: true };
    state.file = detail({ kind: "image", relPath: "a.jpg", ext: "jpg" });
    render(<App />);
    await screen.findByText("a.jpg");
    expect(screen.queryByRole("button", { name: "Play on PC" })).toBeNull();
  });

  it("starts a file opened by a link where it was left", async () => {
    state.file = detail({ codec: "h264", resumePosition: 30 });
    render(<App />);
    await screen.findByText("clip.mp4");
    const el = document.querySelector("video")!;
    fireEvent.loadedMetadata(el);
    expect(el.currentTime).toBe(30);
  });

  it("starts where the PC left it since it was last open here", async () => {
    state.file = detail({ codec: "h264", resumePosition: 30 });
    const client = new QueryClient();
    const show = () =>
      render(
        <QueryClientProvider client={client}>
          <I18nProvider>
            <AudioProvider>
              <RemoteProvider>
                <FileView workspaceId="a" fileId={5} onBack={() => {}} resume />
              </RemoteProvider>
            </AudioProvider>
          </I18nProvider>
        </QueryClientProvider>,
      );
    const first = show();
    await screen.findByText("clip.mp4");
    first.unmount();
    await new Promise((r) => setTimeout(r, 0));
    state.file = detail({ codec: "h264", resumePosition: 50 });
    show();
    await screen.findByText("clip.mp4");
    const el = document.querySelector("video")!;
    fireEvent.loadedMetadata(el);
    expect(el.currentTime).toBe(50);
  });

  it("only reads the file, and records that it was opened", async () => {
    render(<App />);
    await screen.findByText("clip.mp4");
    // workspace_stats: the library's status bar, under the open file.
    const known = [
      "host_get",
      "theme_get",
      "theme_css_get",
      "home_get",
      "workspaces_list",
      "files_search",
      "file_get",
      "file_record_open",
      "workspace_stats",
    ];
    expect(state.calls.filter((c) => !known.includes(c))).toEqual([]);
  });
});

// The rows the library loaded: their thumbnails stand in for the media.
const row = (id: number, workspaceId = "a", over: Partial<FileRow> = {}) =>
  ({
    id,
    workspaceId,
    relPath: `dir/file${id}.mp4`,
    kind: "video",
    width: 400,
    height: 300,
    thumbStatus: "done",
    hasThumb: 1,
    ...over,
  }) as FileRow;

function renderView(
  props: Partial<ComponentProps<typeof FileView>> = {},
  client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  }),
) {
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <AudioProvider>
          <RemoteProvider>
            <FileView workspaceId="a" fileId={5} onBack={() => {}} {...props} />
          </RemoteProvider>
        </AudioProvider>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

const at = (clientX: number) => ({
  clientX,
  clientY: 300,
  pointerId: 1,
  isPrimary: true,
});
async function press(el: Element, dx: number) {
  await act(async () => {
    fireEvent.pointerDown(el, at(300));
    fireEvent.pointerMove(el, at(300 + dx / 2));
    fireEvent.pointerMove(el, at(300 + dx));
  });
}
async function release(el: Element, dx: number) {
  await act(async () => {
    fireEvent.pointerUp(el, at(300 + dx));
  });
}
const stage = (container: HTMLElement) =>
  container.querySelector<HTMLElement>("[data-stage]");
const thumbOf = (workspaceId: string, id: number) =>
  `${location.origin}/ws/${workspaceId}/thumb/${id}`;

describe("FileView's swipe", () => {
  const swipeProps = () => ({
    row: row(5),
    peek: vi.fn((dir: StepDir) => (dir === 1 ? row(7, "b") : row(4))),
    onStep: vi.fn(async () => true),
  });

  it("only the media box moves; the bar and the details stay put", async () => {
    const props = swipeProps();
    const { container } = renderView(props);
    await screen.findByText("clip.mp4");
    const box = stage(container)!;
    expect(box.querySelector("video")).toBeTruthy();
    await press(container.querySelector("video")!, -100);
    expect(box.querySelector<HTMLElement>("[style]")?.style.transform).toBe(
      "translateX(-100px)",
    );
    // Nothing outside the box carries a transform.
    for (const el of container.querySelectorAll<HTMLElement>("*"))
      if (!box.contains(el)) expect(el.style.transform).toBe("");
    await release(container.querySelector("video")!, -100);
    await waitFor(() =>
      expect(props.onStep).toHaveBeenCalledWith(1, { workspaceId: "a", id: 5 }),
    );
  });

  it("a drag on the details does not step", async () => {
    const props = swipeProps();
    const { container } = renderView(props);
    const name = await screen.findByText("clip.mp4");
    await press(name, -200);
    await release(name, -200);
    await new Promise((r) => setTimeout(r, 300));
    expect(props.onStep).not.toHaveBeenCalled();
    for (const el of container.querySelectorAll<HTMLElement>("*"))
      expect(el.style.transform).toBe("");
  });

  it("dragging brings in the neighbor's thumbnail from its own workspace", async () => {
    const props = swipeProps();
    const { container } = renderView(props);
    await screen.findByText("clip.mp4");
    const box = stage(container)!;
    await press(box, -100);
    const slots = box.querySelectorAll('[aria-hidden="true"]');
    const srcs = [...box.querySelectorAll("[aria-hidden] img")].map((i) =>
      i.getAttribute("src"),
    );
    expect(slots.length).toBeGreaterThanOrEqual(2);
    expect(srcs).toContain(thumbOf("b", 7));
    expect(srcs).toContain(thumbOf("a", 4));
  });

  it("the neighbors' thumbnails load before they are dragged into view", async () => {
    const { container } = renderView(swipeProps());
    await screen.findByText("clip.mp4");
    const box = stage(container)!;
    await press(box, -100);
    const imgs = [...box.querySelectorAll("[aria-hidden] img")];
    expect(imgs.length).toBe(2);
    for (const img of imgs) expect(img.getAttribute("loading")).toBe("eager");
  });

  it("an image of unknown size still holds a box for its thumbnail", async () => {
    state.file = detail({
      kind: "image",
      relPath: "p.jpg",
      duration: null,
      width: null,
      height: null,
    });
    renderView(swipeProps());
    const img = await screen.findByAltText<HTMLImageElement>("p.jpg");
    expect(img.parentElement!.style.aspectRatio).not.toBe("");
  });

  it("a neighbor on the next page shows a spinner", async () => {
    const props = { ...swipeProps(), peek: () => "more" as const };
    const { container } = renderView(props);
    await screen.findByText("clip.mp4");
    const box = stage(container)!;
    await press(box, -100);
    expect(box.querySelector("[aria-hidden] .animate-spin")).toBeTruthy();
  });

  it("a file still loading shows its row's thumbnail, and a swipe on it steps", async () => {
    state.file = new Promise(() => {});
    const props = swipeProps();
    const { container } = renderView(props);
    const box = await waitFor(() => {
      const el = stage(container);
      if (!el) throw new Error("no media box yet");
      return el;
    });
    expect(
      [...box.querySelectorAll("img")].map((i) => i.getAttribute("src")),
    ).toContain(thumbOf("a", 5));
    await press(box, -200);
    await release(box, -200);
    await waitFor(() =>
      expect(props.onStep).toHaveBeenCalledWith(1, { workspaceId: "a", id: 5 }),
    );
  });

  it("a file opened by a link shows the media alone", async () => {
    const { container } = renderView();
    await screen.findByText("clip.mp4");
    expect(container.querySelector("video")).toBeTruthy();
    expect(stage(container)).toBeNull();
    await press(container.querySelector("video")!, -100);
    for (const el of container.querySelectorAll<HTMLElement>("*"))
      expect(el.style.transform).toBe("");
  });

  it("an image shows its thumbnail under it until it loads", async () => {
    state.file = detail({ kind: "image", relPath: "p.jpg", duration: null });
    const { container } = renderView(swipeProps());
    const img = await screen.findByAltText<HTMLImageElement>("p.jpg");
    const under = () =>
      [...container.querySelectorAll("img")].filter(
        (i) => i.getAttribute("src") === thumbOf("a", 5),
      );
    expect(under()).toHaveLength(1);
    fireEvent.load(img);
    expect(under()).toHaveLength(0);
  });
});

/** A stand-in for navigator.mediaSession: what it shows and its handlers. */
function stubMediaSession() {
  const handlers = new Map<string, MediaSessionActionHandler>();
  const session = {
    metadata: null as {
      title: string;
      artist: string;
      artwork: { src: string }[];
    } | null,
    playbackState: "none" as MediaSessionPlaybackState,
    setActionHandler: (action: string, h: MediaSessionActionHandler | null) => {
      if (h) handlers.set(action, h);
      else handlers.delete(action);
    },
    setPositionState: vi.fn(),
  };
  Object.defineProperty(navigator, "mediaSession", {
    value: session,
    configurable: true,
  });
  vi.stubGlobal(
    "MediaMetadata",
    class {
      title: string;
      artist: string;
      artwork: { src: string }[];
      constructor(init: MediaMetadataInit) {
        this.title = init.title ?? "";
        this.artist = init.artist ?? "";
        this.artwork = (init.artwork ?? []).map((a) => ({ src: a.src }));
      }
    },
  );
  return {
    session,
    has: (action: string) => handlers.has(action),
    fire: (action: string, details: Partial<MediaSessionActionDetails> = {}) =>
      act(() =>
        handlers.get(action)!({
          action,
          ...details,
        } as MediaSessionActionDetails),
      ),
  };
}

describe("FileView's OS media controls", () => {
  let os: ReturnType<typeof stubMediaSession>;
  let play: ReturnType<typeof vi.fn>;
  let pause: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    os = stubMediaSession();
    play = vi.fn(() => Promise.resolve());
    pause = vi.fn();
    HTMLMediaElement.prototype.play = play as never;
    HTMLMediaElement.prototype.pause = pause as never;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, "mediaSession");
  });

  it("shows the playing file's name, folder and cover", async () => {
    renderView();
    await screen.findByText("clip.mp4");
    expect(os.session.metadata).toEqual({
      title: "clip.mp4",
      artist: "trips/2024",
      artwork: [{ src: thumbOf("a", 5) }],
    });
    expect(os.has("seekto")).toBe(true);
  });

  it("plays, pauses and seeks the file from the lock screen", async () => {
    const { container } = renderView();
    await screen.findByText("clip.mp4");
    const video = container.querySelector("video")!;
    os.fire("play");
    expect(play).toHaveBeenCalled();
    os.fire("pause");
    expect(pause).toHaveBeenCalled();
    os.fire("seekto", { seekTime: 30 });
    expect(video.currentTime).toBe(30);
  });

  it.each([
    ["video", "clip.mp4"],
    ["audio", "clip.mp3"],
  ])("tells the OS the speed chosen for %s", async (kind, relPath) => {
    state.file = detail({ kind, relPath });
    renderView();
    await screen.findByText(relPath);
    fireEvent.click(screen.getByRole("button", { name: "Playback speed: 1×" }));
    fireEvent.click(screen.getByRole("radio", { name: "1.5×" }));
    expect(os.session.setPositionState).toHaveBeenLastCalledWith(
      expect.objectContaining({ playbackRate: 1.5 }),
    );
  });

  it("next and previous step like a swipe, carrying on playing when it was", async () => {
    const onStep = vi.fn(async () => true);
    const { container } = renderView({ onStep });
    await screen.findByText("clip.mp4");
    os.fire("nexttrack");
    expect(onStep).toHaveBeenLastCalledWith(
      1,
      { workspaceId: "a", id: 5 },
      false,
    );
    fireEvent.play(container.querySelector("video")!);
    os.fire("previoustrack");
    expect(onStep).toHaveBeenLastCalledWith(
      -1,
      { workspaceId: "a", id: 5 },
      true,
    );
  });

  it("offers no next or previous for a file opened by a link", async () => {
    renderView();
    await screen.findByText("clip.mp4");
    expect(os.has("nexttrack")).toBe(false);
    expect(os.has("previoustrack")).toBe(false);
  });

  it("a picture leaves the controls empty", async () => {
    state.file = detail({ kind: "image", relPath: "p.jpg", duration: null });
    renderView();
    await screen.findByText("p.jpg");
    expect(os.session.metadata).toBeNull();
  });
});

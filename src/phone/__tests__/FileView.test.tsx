import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { mediaSrcOf } from "@/lib/mediaSrc";
import { App } from "../App";
import { selectedWorkspace } from "../bridge";

const state = vi.hoisted(
  (): { calls: string[]; args: unknown[]; file: unknown } => ({
    calls: [],
    args: [],
    file: null,
  }),
);
vi.hoisted(() => {
  (globalThis as unknown as { api: unknown }).api = {
    invoke: async (channel: string, args?: unknown) => {
      state.calls.push(channel);
      state.args.push(args);
      if (channel === "workspaces_list")
        return {
          workspaces: [{ id: "a", path: "/p", label: "V", active: false }],
          collections: [],
        };
      if (channel === "file_get") {
        if (state.file instanceof Error) throw state.file;
        return state.file;
      }
      return { items: [], nextCursor: null };
    },
    on: () => () => {},
  };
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

  it("shows the rating and favorite read-only", async () => {
    state.file = detail({ favorite: 1, rating: 4 });
    render(<App />);
    await screen.findByText("clip.mp4");
    expect(screen.getByRole("img", { name: "Favorites" })).toBeTruthy();
    const stars = screen.getByRole("img", { name: "Rated 4 of 5" });
    expect(stars.textContent).toBe("★★★★☆");
    // Rating and favorite are not controls; the buttons are the way back, the player and the scene tiles.
    const labels = screen
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label"))
      .filter((l) => !l?.startsWith("Go to"));
    expect(labels).toEqual(["Back", "Play", "Fullscreen"]);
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

  it("only reads the file", async () => {
    render(<App />);
    await screen.findByText("clip.mp4");
    const known = ["workspaces_list", "files_search", "file_get"];
    expect(state.calls.filter((c) => !known.includes(c))).toEqual([]);
  });
});

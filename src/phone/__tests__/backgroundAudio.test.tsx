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
import { mediaSrcOf } from "@/lib/mediaSrc";
import { App } from "../App";
import { selectedWorkspace } from "../bridge";

// src/ipc/client captures window.api when it is first imported, so the stub
// is installed before that.
const state = vi.hoisted(() => ({
  files: [] as { id: number; workspaceId: string }[],
}));
vi.hoisted(() => {
  (globalThis as unknown as { api: unknown }).api = {
    invoke: async (channel: string, args?: unknown) => {
      if (channel === "workspaces_list")
        return {
          workspaces: ["a", "b"].map((id) => ({
            id,
            path: `/p/${id}`,
            label: id === "a" ? "Music" : "Other",
            active: false,
          })),
          collections: [],
        };
      if (channel === "files_search")
        return { items: state.files, nextCursor: null };
      if (channel === "file_get") {
        const a = args as { id: number; workspaceId: string };
        // As the host answers: without the workspace the file is in.
        return {
          ...state.files.find((f) => f.id === a.id),
          workspaceId: undefined,
          size: 1,
          tags: [],
          bookmarks: [],
          note: "",
        };
      }
      return undefined;
    },
    on: () => () => {},
  };
});

const file = (id: number, name: string, kind: string) => ({
  id,
  workspaceId: "a",
  relPath: `dir/${name}`,
  kind,
  ext: name.split(".").pop(),
  duration: kind === "image" ? null : 200,
  thumbStatus: "done",
  hasThumb: 1,
});

let play: ReturnType<typeof vi.fn>;
let pause: ReturnType<typeof vi.fn>;

beforeEach(() => {
  // A phone: happy-dom's window is 1024 px, which is the tablet layout.
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  // happy-dom plays nothing, so the element's events come from here.
  play = vi.fn(function (this: HTMLMediaElement) {
    this.dispatchEvent(new Event("play"));
    return Promise.resolve();
  });
  pause = vi.fn(function (this: HTMLMediaElement) {
    this.dispatchEvent(new Event("pause"));
  });
  HTMLMediaElement.prototype.play = play as never;
  HTMLMediaElement.prototype.pause = pause as never;
  localStorage.clear();
  selectedWorkspace.set("a");
  history.replaceState(null, "", "/");
  state.files = [
    file(1, "song1.mp3", "audio"),
    file(2, "song2.mp3", "audio"),
    file(3, "clip.mp4", "video"),
    file(4, "photo.jpg", "image"),
  ];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const audio = () => document.querySelector("audio")!;
const bar = () => screen.queryByRole("region", { name: "Audio player" });

async function open(name: string) {
  // The row, not the bar's button for the same file ("Open details: ...").
  fireEvent.click(
    await screen.findByRole("button", {
      name: new RegExp(`^(?!Open).*${name}`),
    }),
  );
  await screen.findByText(name, { selector: "[data-library] ~ * *" });
}
async function close() {
  // happy-dom's history.back() fires no popstate.
  history.replaceState(null, "", "/");
  await act(async () => {
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
}
function playedTo(sec: number) {
  act(() => {
    audio().currentTime = sec;
    fireEvent.timeUpdate(audio());
  });
}

describe("audio on the phone after its file view closes", () => {
  it("opening an audio file plays it, with no bar over its own view", async () => {
    render(<App />);
    await open("song1.mp3");
    expect(audio().getAttribute("src")).toBe(
      mediaSrcOf(location.origin, "a", 1),
    );
    expect(play).toHaveBeenCalledTimes(1);
    expect(bar()).toBeNull();
  });

  it("keeps the same element playing, and shows the bar, once closed", async () => {
    render(<App />);
    await open("song1.mp3");
    const el = audio();
    playedTo(42);
    await close();
    expect(audio()).toBe(el);
    expect(pause).not.toHaveBeenCalled();
    expect(within(bar()!).getByText("song1.mp3")).toBeTruthy();
    expect(
      within(bar()!).getByRole("slider").getAttribute("aria-valuenow"),
    ).toBe("42");
  });

  it("the bar's thumbnail bobs only while the audio plays", async () => {
    render(<App />);
    await open("song1.mp3");
    await close();
    expect(within(bar()!).getByTestId("now-playing")).toBeTruthy();
    fireEvent.click(within(bar()!).getByRole("button", { name: "Pause" }));
    expect(within(bar()!).queryByTestId("now-playing")).toBeNull();
  });

  it("the bar's thumbnail stays plain under reduce motion", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    render(<App />);
    await open("song1.mp3");
    await close();
    expect(within(bar()!).getByRole("button", { name: "Pause" })).toBeTruthy();
    expect(within(bar()!).queryByTestId("now-playing")).toBeNull();
  });

  it("the bar pauses and resumes", async () => {
    render(<App />);
    await open("song1.mp3");
    await close();
    fireEvent.click(within(bar()!).getByRole("button", { name: "Pause" }));
    expect(pause).toHaveBeenCalledTimes(1);
    fireEvent.click(within(bar()!).getByRole("button", { name: "Play" }));
    expect(play).toHaveBeenCalledTimes(2);
  });

  it("the bar's name opens the file as it stands", async () => {
    render(<App />);
    await open("song1.mp3");
    playedTo(42);
    await close();
    fireEvent.click(within(bar()!).getByRole("button", { name: "Pause" }));
    play.mockClear();
    fireEvent.click(within(bar()!).getByRole("button", { name: /song1/ }));
    await screen.findByText("song1.mp3", { selector: "[data-library] ~ * *" });
    expect(location.search).toBe("?w=a&f=1");
    expect(play).not.toHaveBeenCalled();
    expect(screen.getByRole("slider").getAttribute("aria-valuenow")).toBe("42");
  });

  it("opening the paused file from the list carries on where it was", async () => {
    render(<App />);
    await open("song1.mp3");
    playedTo(42);
    await close();
    fireEvent.click(within(bar()!).getByRole("button", { name: "Pause" }));
    play.mockClear();
    await open("song1.mp3");
    expect(play).toHaveBeenCalledTimes(1);
    expect(audio().currentTime).toBe(42);
  });

  it("the bar's close button stops the audio and hides the bar", async () => {
    render(<App />);
    await open("song1.mp3");
    await close();
    fireEvent.click(
      within(bar()!).getByRole("button", { name: "Close player" }),
    );
    expect(document.querySelector("audio")).toBeNull();
    expect(bar()).toBeNull();
  });

  it("another audio file replaces it, from the start", async () => {
    render(<App />);
    await open("song1.mp3");
    playedTo(42);
    await close();
    await open("song2.mp3");
    expect(audio().getAttribute("src")).toBe(
      mediaSrcOf(location.origin, "a", 2),
    );
    expect(play).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("slider").getAttribute("aria-valuenow")).toBe("0");
  });

  it("a video pauses it when it starts, not when it opens", async () => {
    render(<App />);
    await open("song1.mp3");
    await close();
    await open("clip.mp4");
    expect(pause).not.toHaveBeenCalled();
    act(() => {
      fireEvent.play(document.querySelector("video")!);
    });
    expect(pause.mock.contexts).toEqual([audio()]);
    await close();
    expect(within(bar()!).getByRole("button", { name: "Play" })).toBeTruthy();
  });

  it.each([
    [
      "the bar's play button",
      async () => {
        fireEvent.click(within(bar()!).getByRole("button", { name: "Play" }));
      },
    ],
    ["opening it from the list", () => open("song1.mp3")],
  ])(
    "after a failed load, %s loads it again from where it was",
    async (_, retry) => {
      render(<App />);
      await open("song1.mp3");
      playedTo(42);
      await close();
      const el = audio();
      act(() => el.pause());
      Object.defineProperty(el, "error", { value: { code: 2 } });
      // As the browser does, load() goes back to the start.
      const load = vi.fn(() => {
        el.currentTime = 0;
      });
      el.load = load;
      play.mockClear();
      await retry();
      expect(load).toHaveBeenCalledTimes(1);
      expect(el.currentTime).toBe(42);
      expect(play).toHaveBeenCalledTimes(1);
    },
  );

  it("a picture leaves it playing", async () => {
    render(<App />);
    await open("song1.mp3");
    await close();
    await open("photo.jpg");
    expect(pause).not.toHaveBeenCalled();
    expect(audio().getAttribute("src")).toBe(
      mediaSrcOf(location.origin, "a", 1),
    );
  });

  it("plays on, from its own workspace, across a switch", async () => {
    render(<App />);
    await open("song1.mp3");
    const el = audio();
    await close();
    fireEvent.click(screen.getByRole("button", { name: "Switch workspace" }));
    fireEvent.click(await screen.findByRole("button", { name: "Other" }));
    await waitFor(() => expect(bar()).not.toBeNull());
    expect(audio()).toBe(el);
    expect(el.getAttribute("src")).toBe(mediaSrcOf(location.origin, "a", 1));
  });

  it("an audio file opened by a link is loaded into the same player", async () => {
    history.replaceState(null, "", "/?w=a&f=1");
    render(<App />);
    await screen.findByText("song1.mp3", { selector: "[data-library] ~ * *" });
    await waitFor(() =>
      expect(audio().getAttribute("src")).toBe(
        mediaSrcOf(location.origin, "a", 1),
      ),
    );
    await close();
    expect(within(bar()!).getByText("song1.mp3")).toBeTruthy();
  });
});

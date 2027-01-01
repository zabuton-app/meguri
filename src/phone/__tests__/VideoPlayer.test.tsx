import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { REMUX_SEEK_DELAY_MS } from "../player/usePlayer";
import { HINT_MS } from "../player/usePressHint";
import { DOUBLE_TAP_MS } from "../player/useSideTaps";
import { App } from "../App";
import { selectedWorkspace } from "../bridge";

const state = vi.hoisted((): { file: unknown } => ({ file: null }));
vi.hoisted(() => {
  (globalThis as unknown as { api: unknown }).api = {
    invoke: async (channel: string) => {
      if (channel === "workspaces_list")
        return {
          workspaces: [{ id: "a", path: "/p", label: "V", active: false }],
          collections: [],
        };
      if (channel === "file_get") return state.file;
      return { items: [], nextCursor: null };
    },
    on: () => () => {},
  };
});

const detail = (over: Record<string, unknown> = {}) => ({
  id: 5,
  workspaceId: "a",
  relPath: "clip.mp4",
  kind: "video",
  ext: "mp4",
  codec: "h264",
  size: 2048,
  duration: 600,
  thumbStatus: "done",
  hasThumb: 1,
  tags: [],
  bookmarks: [],
  ...over,
});

let play: ReturnType<typeof vi.fn>;
let pause: ReturnType<typeof vi.fn>;

async function open() {
  const view = render(<App />);
  await screen.findByText(/clip\./);
  return view.container.querySelector("video")!;
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  localStorage.clear();
  selectedWorkspace.set("a");
  history.replaceState(null, "", "/?f=5");
  state.file = detail();
  play = vi.fn(() => Promise.resolve());
  pause = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(
    play as never,
  );
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(
    pause as never,
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as { requestFullscreen?: unknown })
    .requestFullscreen;
});

describe("video player", () => {
  it("has no native controls and plays through the custom ones", async () => {
    const video = await open();
    expect(video.hasAttribute("controls")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(play).toHaveBeenCalled();
    act(() => {
      fireEvent.play(video);
    });
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
  });

  it("tapping the video toggles play", async () => {
    const video = await open();
    fireEvent.click(video);
    expect(play).toHaveBeenCalledTimes(1);
    act(() => {
      fireEvent.play(video);
    });
    fireEvent.click(video);
    expect(pause).toHaveBeenCalledTimes(1);
  });

  describe("double tap on the sides", () => {
    // A 300 px wide video: the left and right thirds seek, the middle plays.
    const place = (video: HTMLVideoElement) => {
      video.getBoundingClientRect = () =>
        ({
          left: 0,
          top: 0,
          width: 300,
          height: 200,
          right: 300,
          bottom: 200,
        }) as DOMRect;
      Object.defineProperty(video, "currentTime", {
        value: 30,
        writable: true,
        configurable: true,
      });
      act(() => {
        fireEvent.timeUpdate(video);
      });
    };

    it("double tap on the right goes forward 10 s without toggling play", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const video = await open();
      place(video);
      fireEvent.click(video, { clientX: 280 });
      fireEvent.click(video, { clientX: 280 });
      expect(video.currentTime).toBe(40);
      act(() => {
        vi.advanceTimersByTime(DOUBLE_TAP_MS);
      });
      expect(play).not.toHaveBeenCalled();
      expect(screen.getByText("+10")).toBeTruthy();
    });

    it("double tap on the left goes back 10 s", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const video = await open();
      place(video);
      fireEvent.click(video, { clientX: 20 });
      fireEvent.click(video, { clientX: 20 });
      expect(video.currentTime).toBe(20);
      expect(screen.getByText("-10")).toBeTruthy();
    });

    it("skips in a row add up", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const video = await open();
      place(video);
      for (let i = 0; i < 3; i++) fireEvent.click(video, { clientX: 280 });
      expect(video.currentTime).toBe(50);
      expect(screen.getByText("+20")).toBeTruthy();
    });

    it("each tap after a double tap skips on, and none toggles play", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const video = await open();
      place(video);
      for (let i = 0; i < 3; i++) fireEvent.click(video, { clientX: 280 });
      expect(video.currentTime).toBe(50);
      // Still on the lit side, though past its third.
      fireEvent.click(video, { clientX: 190 });
      expect(video.currentTime).toBe(60);
      // Back again, after one too many.
      fireEvent.click(video, { clientX: 20 });
      expect(video.currentTime).toBe(50);
      act(() => {
        vi.advanceTimersByTime(DOUBLE_TAP_MS);
      });
      expect(play).not.toHaveBeenCalled();
    });

    it("a single tap skips no more once the skipping is over", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const video = await open();
      place(video);
      for (let i = 0; i < 2; i++) fireEvent.click(video, { clientX: 280 });
      act(() => {
        vi.advanceTimersByTime(HINT_MS);
      });
      fireEvent.click(video, { clientX: 280 });
      act(() => {
        vi.advanceTimersByTime(DOUBLE_TAP_MS);
      });
      expect(video.currentTime).toBe(40);
      expect(play).not.toHaveBeenCalled();
    });

    it("single taps on a side do nothing, however many", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const video = await open();
      place(video);
      for (let i = 0; i < 3; i++) {
        fireEvent.click(video, { clientX: 280 });
        act(() => {
          vi.advanceTimersByTime(DOUBLE_TAP_MS + 1);
        });
      }
      expect(play).not.toHaveBeenCalled();
      expect(video.currentTime).toBe(30);
    });

    it("a tap on a side does not pair with one on the other", async () => {
      const video = await open();
      place(video);
      fireEvent.click(video, { clientX: 280 });
      fireEvent.click(video, { clientX: 20 });
      expect(play).not.toHaveBeenCalled();
      expect(video.currentTime).toBe(30);
    });

    it("a tap in the middle after one on a side toggles play once", async () => {
      const video = await open();
      place(video);
      fireEvent.click(video, { clientX: 280 });
      fireEvent.click(video, { clientX: 150 });
      expect(play).toHaveBeenCalledTimes(1);
    });

    it("a tap in the middle toggles play at once", async () => {
      const video = await open();
      place(video);
      fireEvent.click(video, { clientX: 150 });
      expect(play).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("hint-play")).toBeTruthy();
    });
  });

  it("puts play left of the seek bar and fullscreen right of it, without ±10 s", async () => {
    await open();
    const slider = screen.getByRole("slider");
    const row = slider.closest(".flex.items-start")!;
    const labels = Array.from(row.querySelectorAll(":scope > button")).map(
      (b) => b.getAttribute("aria-label"),
    );
    expect(labels).toEqual(["Play", "Playback speed: 1×", "Fullscreen"]);
    const kids = Array.from(row.children);
    expect(kids.indexOf(slider.closest(".flex-1")!)).toBe(1);
    expect(screen.queryByRole("button", { name: /10 seconds/ })).toBeNull();
  });

  it("changes playback speed and keeps the choices inside fullscreen", async () => {
    const backdrop = () =>
      document.querySelector('[data-slot="dialog-overlay"]');
    const request = vi.fn(() => Promise.resolve());
    HTMLElement.prototype.requestFullscreen = request;
    const video = await open();
    fireEvent.click(screen.getByRole("button", { name: "Playback speed: 1×" }));
    // Outside the player, whose surroundings listen for swipes.
    expect(
      video.parentElement!.parentElement!.contains(screen.getByRole("dialog")),
    ).toBe(false);
    // The tap that dismisses the sheet lands on the backdrop, not the video.
    expect(backdrop()).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "1.5×" }));
    expect(video.playbackRate).toBe(1.5);
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Fullscreen" }));
    const wrapper = request.mock.contexts[0] as HTMLElement;
    Object.defineProperty(document, "fullscreenElement", {
      value: wrapper,
      configurable: true,
    });
    act(() => {
      document.dispatchEvent(new Event("fullscreenchange"));
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Playback speed: 1.5×" }),
    );
    const choices = screen.getByRole("radiogroup", { name: "Playback speed" });
    expect(wrapper.contains(choices)).toBe(true);
    expect(wrapper.contains(backdrop())).toBe(true);
  });

  it("fullscreen goes to the wrapper with the controls", async () => {
    const request = vi.fn(() => Promise.resolve());
    HTMLElement.prototype.requestFullscreen = request;
    const video = await open();
    fireEvent.click(screen.getByRole("button", { name: "Fullscreen" }));
    expect(request).toHaveBeenCalledTimes(1);
    const el = request.mock.contexts[0] as HTMLElement;
    expect(el.contains(video)).toBe(true);
    expect(el.querySelector('[role="slider"]')).toBeTruthy();
  });

  it("limits the video height outside fullscreen only", async () => {
    const video = await open();
    expect(video.className).toContain(
      "max-h-[calc(60svh/var(--phone-scale,1))]",
    );
    expect(video.className).toContain("object-contain");
    fireEvent.click(screen.getByRole("button", { name: "Fullscreen" }));
    expect(video.className).not.toContain(
      "max-h-[calc(60svh/var(--phone-scale,1))]",
    );
  });

  it("without requestFullscreen the wrapper becomes a fixed layer", async () => {
    const video = await open();
    // The wrapper holds the video's own box and the controls row.
    const wrapper = video.parentElement!.parentElement!;
    fireEvent.click(screen.getByRole("button", { name: "Fullscreen" }));
    expect(wrapper.className).toContain("fixed");
    fireEvent.click(screen.getByRole("button", { name: "Exit fullscreen" }));
    expect(wrapper.className).not.toContain("fixed");
  });

  it("a remuxed mkv seeks with t", async () => {
    state.file = detail({ relPath: "clip.mkv", ext: "mkv" });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const video = await open();
    fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowRight" });
    act(() => {
      vi.advanceTimersByTime(REMUX_SEEK_DELAY_MS);
    });
    expect(video.getAttribute("src")).toMatch(/\?t=5$/);
  });

  it("follows fullscreenchange, including an exit by the system", async () => {
    HTMLElement.prototype.requestFullscreen = vi.fn(() => Promise.resolve());
    const video = await open();
    // The wrapper holds the video's own box and the controls row.
    const wrapper = video.parentElement!.parentElement!;
    const setFs = (el: Element | null) => {
      Object.defineProperty(document, "fullscreenElement", {
        value: el,
        configurable: true,
      });
      act(() => {
        document.dispatchEvent(new Event("fullscreenchange"));
      });
    };
    try {
      setFs(wrapper);
      expect(
        screen.getByRole("button", { name: "Exit fullscreen" }),
      ).toBeTruthy();
      expect(wrapper.className).toContain("bg-black");
      setFs(null);
      expect(screen.getByRole("button", { name: "Fullscreen" })).toBeTruthy();
      expect(wrapper.className).not.toContain("bg-black");
    } finally {
      delete (document as { fullscreenElement?: unknown }).fullscreenElement;
    }
  });

  describe("scenes in fullscreen", () => {
    // The wrapper holds the video's own box and the controls row; the file
    // view below has a scene strip of its own.
    const wrapperOf = (video: HTMLVideoElement) =>
      video.parentElement!.parentElement!;
    const scenes = (video: HTMLVideoElement) =>
      within(wrapperOf(video)).queryByRole("list", { name: "Scenes" });
    const swipe = (video: HTMLVideoElement, dy: number, dx = 0) => {
      fireEvent.pointerDown(video, {
        pointerId: 1,
        clientX: 100,
        clientY: 300,
      });
      fireEvent.pointerUp(video, {
        pointerId: 1,
        clientX: 100 + dx,
        clientY: 300 + dy,
      });
    };
    async function openFullscreen() {
      const video = await open();
      fireEvent.click(screen.getByRole("button", { name: "Fullscreen" }));
      return video;
    }

    it("a swipe up shows the scenes and a swipe down hides them", async () => {
      const video = await openFullscreen();
      swipe(video, -80);
      expect(scenes(video)).toBeTruthy();
      swipe(video, 80);
      expect(scenes(video)).toBeNull();
    });

    it("the scenes slide up from below and back down", async () => {
      const video = await openFullscreen();
      const band = wrapperOf(video).querySelector("[data-scenes-band]")!;
      expect(band.className).toContain("translate-y-full");
      swipe(video, -80);
      expect(band.className).toContain("translate-y-0");
      expect(band.className).toContain("transition-transform");
      swipe(video, 80);
      expect(band.className).toContain("translate-y-full");
      expect(band.hasAttribute("inert")).toBe(true);
    });

    it("a short or sideways swipe does nothing", async () => {
      const video = await openFullscreen();
      swipe(video, -20);
      expect(scenes(video)).toBeNull();
      swipe(video, -80, 100);
      expect(scenes(video)).toBeNull();
    });

    it("a scene seeks and the strip stays open", async () => {
      const video = await openFullscreen();
      swipe(video, -80);
      fireEvent.click(
        within(scenes(video)!).getByRole("button", { name: "Go to 1:15" }),
      );
      expect(video.currentTime).toBe(75);
      expect(scenes(video)).toBeTruthy();
    });

    it("no scenes outside fullscreen", async () => {
      const video = await open();
      swipe(video, -80);
      expect(scenes(video)).toBeNull();
    });

    it("leaving fullscreen closes the scenes", async () => {
      const video = await openFullscreen();
      swipe(video, -80);
      fireEvent.click(screen.getByRole("button", { name: "Exit fullscreen" }));
      fireEvent.click(screen.getByRole("button", { name: "Fullscreen" }));
      expect(scenes(video)).toBeNull();
    });

    it("the click that ends a swipe does not toggle play, the next tap does", async () => {
      const video = await openFullscreen();
      swipe(video, -80);
      fireEvent.click(video, { detail: 1 });
      expect(play).not.toHaveBeenCalled();
      fireEvent.pointerDown(video, {
        pointerId: 1,
        clientX: 100,
        clientY: 300,
      });
      fireEvent.pointerUp(video, { pointerId: 1, clientX: 100, clientY: 300 });
      fireEvent.click(video, { detail: 1 });
      expect(play).toHaveBeenCalledTimes(1);
    });

    it("a cancelled swipe does nothing", async () => {
      const video = await openFullscreen();
      fireEvent.pointerDown(video, {
        pointerId: 1,
        clientX: 100,
        clientY: 300,
      });
      fireEvent.pointerCancel(video, { pointerId: 1 });
      fireEvent.pointerUp(video, { pointerId: 1, clientX: 100, clientY: 200 });
      expect(scenes(video)).toBeNull();
    });
  });
});

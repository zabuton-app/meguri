import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { I18nProvider } from "@/i18n/I18nProvider";
import type { FileRow } from "@/ipc/types";
import { AudioPlayer } from "../player/AudioPlayer";
import { AudioProvider } from "../player/AudioProvider";
import { useAudioActions } from "../player/audioContext";
import type { Player } from "../player/usePlayer";

const player: Player = {
  ref: () => {},
  src: "/media/a/1",
  position: 0,
  duration: 100,
  canSeek: true,
  playing: false,
  play: () => {},
  pause: () => {},
  toggle: () => {},
  seek: () => {},
  seekBy: () => {},
};

const created = vi.fn();
const resumed = vi.fn();
const closed = vi.fn();
class FakeContext {
  destination = {};
  constructor() {
    created();
  }
  createAnalyser() {
    return {
      fftSize: 0,
      frequencyBinCount: 32,
      getByteFrequencyData: () => {},
      connect: () => {},
    };
  }
  createMediaElementSource() {
    return { connect: () => {} };
  }
  resume() {
    resumed();
    return Promise.resolve();
  }
  close() {
    closed();
    return Promise.resolve();
  }
}

const song = { id: 1, workspaceId: "a", relPath: "song.mp3" } as FileRow;
let actions: ReturnType<typeof useAudioActions>;
function Actions() {
  const current = useAudioActions();
  useEffect(() => {
    actions = current;
  }, [current]);
  return null;
}
const view = (open: boolean, cover?: string) => (
  <I18nProvider>
    <AudioProvider>
      <Actions />
      {open && <AudioPlayer player={player} cover={cover} bookmarks={[]} />}
    </AudioProvider>
  </I18nProvider>
);
function show(cover?: string) {
  const shown = render(view(true, cover));
  act(() => actions.open(song, false));
  return shown;
}

beforeEach(() => {
  closed.mockClear();
  created.mockClear();
  resumed.mockClear();
  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    clearRect: () => {},
    fillRect: () => {},
  } as never);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("audio player", () => {
  it("shows the thumbnail as the cover", () => {
    const { container } = show("/thumb/1");
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/thumb/1");
    expect(img.parentElement!.className).toContain("h-60 w-60");
  });

  it("shows a music icon without a thumbnail", () => {
    const { container } = show();
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg.lucide-music")).not.toBeNull();
  });

  it("toggles to the visualizer and back", () => {
    const { container } = show("/thumb/1");
    const canvas = container.querySelector("canvas")!;
    expect(canvas.hidden).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Show visualizer" }));
    expect(canvas.hidden).toBe(false);
    expect(container.querySelector("img")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show cover" }));
    expect(canvas.hidden).toBe(true);
    expect(container.querySelector("img")).not.toBeNull();
  });

  it("hides the toggle without Web Audio", () => {
    vi.stubGlobal("AudioContext", undefined);
    show();
    expect(screen.queryByRole("button", { name: /Show/ })).toBeNull();
  });

  it("does not touch Web Audio when playing without the visualizer", () => {
    const { container } = show();
    act(() => {
      fireEvent.play(container.querySelector("audio")!);
    });
    expect(created).toHaveBeenCalledTimes(0);
  });

  it("creates and resumes one context on the first toggle only", () => {
    show();
    const toggle = () =>
      fireEvent.click(screen.getByRole("button", { name: /^Show/ }));
    toggle();
    toggle();
    toggle();
    expect(created).toHaveBeenCalledTimes(1);
    expect(resumed).toHaveBeenCalledTimes(1);
  });

  it("keeps its context, which the sound goes through, until the audio is closed", () => {
    const { rerender } = show();
    fireEvent.click(screen.getByRole("button", { name: "Show visualizer" }));
    rerender(view(false));
    expect(closed).not.toHaveBeenCalled();
    // Opened again, it takes the same one.
    rerender(view(true));
    fireEvent.click(screen.getByRole("button", { name: "Show visualizer" }));
    expect(created).toHaveBeenCalledTimes(1);
    act(() => actions.close());
    expect(closed).toHaveBeenCalledTimes(1);
  });
});

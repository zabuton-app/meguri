import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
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
  playFailed: false,
  speed: 1,
  play: () => {},
  pause: () => {},
  toggle: () => {},
  setSpeed: () => {},
  seek: () => {},
  seekBy: () => {},
};

/** Whether the browser lets a context start now: false outside a tap. */
let mayStart = true;
let contexts: FakeContext[] = [];
class FakeContext extends EventTarget {
  state = "suspended";
  destination = {};
  sampleRate = 48_000;
  createMediaElementSource = vi.fn(() => ({ connect: () => {} }));
  close = vi.fn(() => {
    this.state = "closed";
    return Promise.resolve();
  });
  resume = vi.fn(() => {
    if (mayStart) this.become("running");
    return Promise.resolve();
  });
  constructor() {
    super();
    contexts.push(this);
  }
  become(state: string) {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
  createAnalyser() {
    return {
      context: this,
      fftSize: 0,
      frequencyBinCount: 32,
      getByteFrequencyData: (data: Uint8Array) => data.fill(255),
      connect: () => {},
    };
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
const queryClient = new QueryClient();
const view = (open: boolean, cover?: string, playing = false) => (
  <QueryClientProvider client={queryClient}>
    <I18nProvider>
      <AudioProvider>
        <Actions />
        {open && (
          <AudioPlayer
            player={{ ...player, playing }}
            cover={cover}
            bookmarks={[]}
          />
        )}
      </AudioProvider>
    </I18nProvider>
  </QueryClientProvider>
);
function show(cover?: string, playing?: boolean) {
  const shown = render(view(true, cover, playing));
  act(() => actions.open(song, false));
  return shown;
}

beforeEach(() => {
  localStorage.clear();
  mayStart = true;
  contexts = [];
  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    setTransform: () => {},
    clearRect: () => {},
  } as never);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const canvas = () => screen.queryByTestId("audio-spectrum");
const menuButton = () =>
  screen.queryByRole("button", { name: "Spectrum pattern" });
function pick(name: string) {
  if (!screen.queryByRole("dialog")) fireEvent.click(menuButton()!);
  fireEvent.click(screen.getByRole("button", { name }));
}

describe("audio player", () => {
  it("shows the whole cover in a full-width stage, under the spectrum", () => {
    const { container } = show("/thumb/1");
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/thumb/1");
    expect(img.className).toContain("object-contain");
    expect(img.parentElement!.className).toContain("aspect-video");
    expect(img.parentElement!.className).toContain("w-full");
    // Over the cover, the bars keep to the bottom of the stage.
    expect(canvas()!.parentElement!.className).toContain("h-[35%]");
  });

  it("gives the whole stage to the spectrum without a cover", () => {
    const { container } = show();
    expect(container.querySelector("img")).toBeNull();
    expect(canvas()!.parentElement!.className).toContain("inset-0");
    const note = () =>
      container.querySelector("svg.lucide-music")!.getAttribute("class");
    expect(note()).toContain("top-3.5");
    // Off, the note is all there is.
    pick("Off");
    expect(canvas()).toBeNull();
    expect(note()).toContain("size-1/3");
  });

  it("starts with bars, and changes at once with the sheet left open", () => {
    show();
    expect(canvas()!.dataset.pattern).toBe("bars");
    pick("Ring");
    expect(canvas()!.dataset.pattern).toBe("ring");
    expect(
      screen.getByRole("button", { name: "Ring" }).getAttribute("aria-pressed"),
    ).toBe("true");
    pick("Orbs");
    expect(canvas()!.dataset.pattern).toBe("orbs");
  });

  it("remembers the choice on this phone", () => {
    show();
    pick("Ring");
    cleanup();
    show();
    expect(canvas()!.dataset.pattern).toBe("ring");
    pick("Off");
    cleanup();
    show();
    expect(canvas()).toBeNull();
  });

  it("falls back to bars on a stored value it does not know", () => {
    localStorage.setItem("meguri-phone-spectrum", "gone");
    show();
    expect(canvas()!.dataset.pattern).toBe("bars");
  });

  it("draws in the theme's colors, which the host sends as rgb()", () => {
    // happy-dom does not inherit the variables set on <html>.
    vi.spyOn(window, "getComputedStyle").mockReturnValue({
      getPropertyValue: () => "rgb(16, 32, 48)",
    } as never);
    const fills: unknown[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      setTransform: () => {},
      clearRect: () => {},
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      rect: () => {},
      fill: () => {},
      fillRect: () => {},
      getImageData: () => ({ data: [16, 32, 48, 255] }),
      set fillStyle(v: unknown) {
        fills.push(v);
      },
    } as never);
    let frame: FrameRequestCallback = () => {};
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frame = cb;
      return 1;
    });
    show(undefined, true);
    act(() => frame(16));
    expect(fills).toContain("rgb(16,32,48)");
    expect(fills).not.toContain("rgb(255,255,255)");
  });

  it("has neither spectrum nor button without Web Audio", () => {
    vi.stubGlobal("AudioContext", undefined);
    show();
    expect(canvas()).toBeNull();
    expect(menuButton()).toBeNull();
  });

  it("draws nothing, and stays out of Web Audio, under reduce motion", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("reduce"),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    show();
    expect(canvas()).toBeNull();
    expect((menuButton() as HTMLButtonElement).disabled).toBe(true);
    expect(contexts).toHaveLength(0);
  });

  it("does not touch Web Audio while the spectrum is off", () => {
    localStorage.setItem("meguri-phone-spectrum", "off");
    const { container } = show();
    act(() => {
      fireEvent.play(container.querySelector("audio")!);
    });
    expect(contexts).toHaveLength(0);
  });

  it("builds one context, and routes the element once", () => {
    show();
    pick("Ring");
    pick("Off");
    pick("Bars");
    act(() => actions.open({ ...song, id: 2 }, false));
    expect(contexts).toHaveLength(1);
    expect(contexts[0].createMediaElementSource).toHaveBeenCalledTimes(1);
  });

  it("leaves the element alone until the context runs, which a tap starts", () => {
    // Opened by a link: a routed element would be silent.
    mayStart = false;
    show();
    const [ctx] = contexts;
    expect(ctx.createMediaElementSource).not.toHaveBeenCalled();
    mayStart = true;
    fireEvent.click(document.body);
    expect(ctx.createMediaElementSource).toHaveBeenCalledTimes(1);
  });

  it("wakes a context the phone stopped, once it plays again", () => {
    const { container } = show();
    const [ctx] = contexts;
    // A call: the phone pauses the element and stops the context.
    act(() => ctx.become("interrupted"));
    expect(ctx.state).toBe("interrupted");
    act(() => {
      fireEvent.play(container.querySelector("audio")!);
    });
    expect(ctx.state).toBe("running");
  });

  it("plays on without a spectrum when no context can be made", () => {
    vi.stubGlobal(
      "AudioContext",
      class {
        constructor() {
          throw new Error("too many");
        }
      },
    );
    const { container } = show();
    expect(container.querySelector("audio")).not.toBeNull();
  });

  it("keeps its context, which the sound goes through, until the audio is closed", () => {
    const { rerender } = show();
    rerender(view(false));
    expect(contexts[0].close).not.toHaveBeenCalled();
    // Opened again, it takes the same one.
    rerender(view(true));
    expect(contexts).toHaveLength(1);
    act(() => actions.close());
    expect(contexts[0].close).toHaveBeenCalledTimes(1);
  });
});

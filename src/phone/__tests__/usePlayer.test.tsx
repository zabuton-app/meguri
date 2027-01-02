import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { withStreamSeek } from "@/lib/mediaSrc";
import { REMUX_SEEK_DELAY_MS, usePlayer } from "../player/usePlayer";
import type { Player, PlayerOptions } from "../player/usePlayer";

const SRC = "http://127.0.0.1:1/ws/a/media/7";
const OTHER = "http://127.0.0.1:1/ws/a/media/8";

let player: Player;
function Harness(props: PlayerOptions) {
  const p = usePlayer(props);
  const { ref, src } = p;
  useEffect(() => {
    player = p;
  });
  return <video data-testid="v" ref={ref} src={src} />;
}

const setup = (over: Partial<PlayerOptions> = {}) => {
  const opts = { src: SRC, remuxed: false, duration: 1000, ...over };
  const view = render(<Harness {...opts} />);
  const el = view.getByTestId("v") as HTMLVideoElement;
  return {
    el,
    rerender: (next: Partial<PlayerOptions>) =>
      view.rerender(<Harness {...opts} {...next} />),
  };
};

const set = (el: HTMLVideoElement, prop: string, value: number) =>
  Object.defineProperty(el, prop, {
    value,
    configurable: true,
    writable: true,
  });
const timeupdate = (el: HTMLVideoElement, currentTime: number) => {
  set(el, "currentTime", currentTime);
  act(() => {
    fireEvent.timeUpdate(el);
  });
};
const wait = (ms = REMUX_SEEK_DELAY_MS) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

let playSpy: ReturnType<typeof vi.fn>;
let pauseSpy: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.useFakeTimers();
  playSpy = vi.fn(() => Promise.resolve());
  HTMLMediaElement.prototype.play = playSpy as never;
  pauseSpy = vi.fn();
  HTMLMediaElement.prototype.pause = pauseSpy as never;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("usePlayer", () => {
  it("a new file starts paused although the old one was playing", () => {
    const { el, rerender } = setup();
    act(() => {
      fireEvent.play(el);
    });
    expect(player.playing).toBe(true);
    // Changing src does not fire pause (the load algorithm only sets paused).
    rerender({ src: OTHER });
    expect(player.playing).toBe(false);
    act(() => player.seek(10));
    expect(playSpy).not.toHaveBeenCalled();
  });

  it("sets the playback rate and resets it for a new file", () => {
    const { el, rerender } = setup();
    act(() => player.setSpeed(1.5));
    expect(player.speed).toBe(1.5);
    expect(el.playbackRate).toBe(1.5);

    rerender({ src: OTHER });
    expect(player.speed).toBe(1);
    expect(el.playbackRate).toBe(1);
  });

  it("reapplies the playback rate after a remuxed seek reloads the source", () => {
    const { el } = setup({ remuxed: true });
    act(() => player.setSpeed(1.5));
    act(() => player.seek(120));
    wait();
    el.playbackRate = 1;
    act(() => {
      fireEvent.loadedMetadata(el);
    });
    expect(el.playbackRate).toBe(1.5);
  });

  it("clears a playback error when the same element loads another file", () => {
    const { el, rerender } = setup();
    fireEvent.error(el);
    expect(player.playFailed).toBe(true);
    rerender({ src: OTHER });
    expect(player.playFailed).toBe(false);
  });

  it("direct file seeks by currentTime", () => {
    const { el } = setup();
    act(() => player.seek(30));
    expect(el.currentTime).toBe(30);
    expect(player.src).toBe(SRC);
    expect(player.position).toBe(30);
  });

  it("remuxed file swaps src with t and adds the offset", () => {
    const { el } = setup({ remuxed: true });
    act(() => player.seek(120));
    expect(player.position).toBe(120);
    expect(player.src).toBe(SRC);
    wait();
    expect(player.src).toBe(withStreamSeek(SRC, 120));
    expect(el.getAttribute("src")).toBe(withStreamSeek(SRC, 120));
    timeupdate(el, 5);
    expect(player.position).toBe(125);
  });

  it("a remuxed file re-seeks to the start of the current stream", () => {
    const { el } = setup({ remuxed: true });
    const load = vi.fn();
    el.load = load;
    timeupdate(el, 5);
    act(() => player.seekBy(-10));
    wait();
    expect(player.src).toBe(SRC);
    expect(load).toHaveBeenCalledTimes(1);
    expect(player.position).toBe(0);
  });

  it("uses the floored second as the offset", () => {
    const { el } = setup({ remuxed: true });
    act(() => player.seek(120.7));
    wait();
    expect(player.src).toBe(withStreamSeek(SRC, 120));
    timeupdate(el, 5);
    expect(player.position).toBe(125);
  });

  it("presses within the delay make one swap to the sum and keep playing", () => {
    const { el } = setup({ remuxed: true });
    const srcs: string[] = [];
    const record = () => {
      if (srcs[srcs.length - 1] !== player.src) srcs.push(player.src);
    };
    act(() => {
      fireEvent.play(el);
    });
    record();
    act(() => player.seekBy(10));
    wait(200);
    record();
    act(() => player.seekBy(10));
    wait(200);
    record();
    act(() => player.seekBy(10));
    expect(player.position).toBe(30);
    wait(REMUX_SEEK_DELAY_MS - 1);
    record();
    expect(player.src).toBe(SRC);
    wait(1);
    record();
    expect(srcs).toEqual([SRC, withStreamSeek(SRC, 30)]);
    expect(playSpy).not.toHaveBeenCalled();
    act(() => {
      fireEvent.loadedMetadata(el);
    });
    expect(playSpy).toHaveBeenCalledTimes(1);
  });

  it("a pause while the swapped stream loads is not overridden", () => {
    const { el } = setup({ remuxed: true });
    act(() => {
      fireEvent.play(el);
    });
    act(() => player.seek(10));
    wait();
    act(() => player.pause());
    act(() => {
      fireEvent.loadedMetadata(el);
    });
    expect(playSpy).not.toHaveBeenCalled();
  });

  it("does not resume a paused file after a swap", () => {
    const { el } = setup({ remuxed: true });
    act(() => player.seek(10));
    wait();
    act(() => {
      fireEvent.loadedMetadata(el);
    });
    expect(playSpy).not.toHaveBeenCalled();
  });

  it("takes the duration from the file, else the element for a direct file", () => {
    const { el } = setup({ duration: null });
    expect(player.duration).toBeNull();
    set(el, "duration", 42);
    act(() => {
      fireEvent.durationChange(el);
    });
    expect(player.duration).toBe(42);
    cleanup();
    setup({ duration: 90 });
    expect(player.duration).toBe(90);
  });

  it("remuxed without duration cannot seek", () => {
    const { el } = setup({ remuxed: true, duration: null });
    set(el, "duration", 42);
    act(() => {
      fireEvent.durationChange(el);
    });
    expect(player.duration).toBeNull();
    expect(player.canSeek).toBe(false);
    act(() => player.seek(10));
    wait();
    expect(player.src).toBe(SRC);
    timeupdate(el, 3);
    expect(player.position).toBe(3);
  });

  it("seekBy clamps to [0, duration]", () => {
    const { el } = setup({ duration: 100 });
    timeupdate(el, 95);
    act(() => player.seekBy(10));
    expect(player.position).toBe(100);
    act(() => player.seekBy(-200));
    expect(player.position).toBe(0);
  });

  it("drops a pending seek when the file changes", () => {
    const { rerender } = setup({ remuxed: true });
    act(() => player.seek(50));
    rerender({ src: OTHER });
    wait();
    expect(player.src).toBe(OTHER);
    expect(player.position).toBe(0);
  });

  it("toggles between play and pause", () => {
    const { el } = setup();
    act(() => player.toggle());
    expect(playSpy).toHaveBeenCalledTimes(1);
    act(() => {
      fireEvent.play(el);
    });
    act(() => player.toggle());
    expect(pauseSpy).toHaveBeenCalledTimes(1);
  });
});

describe("usePlayer's autoPlay", () => {
  it("starts the file once it has loaded, and only once", () => {
    const { el } = setup({ autoPlay: true });
    expect(playSpy).not.toHaveBeenCalled();
    act(() => {
      fireEvent.loadedMetadata(el);
    });
    expect(playSpy).toHaveBeenCalledTimes(1);
    act(() => {
      fireEvent.loadedMetadata(el);
    });
    expect(playSpy).toHaveBeenCalledTimes(1);
  });

  it("a pause before the file loads keeps it paused", () => {
    const { el } = setup({ autoPlay: true });
    act(() => player.pause());
    act(() => {
      fireEvent.loadedMetadata(el);
    });
    expect(playSpy).not.toHaveBeenCalled();
  });

  it("without it the file waits for play", () => {
    const { el } = setup();
    act(() => {
      fireEvent.loadedMetadata(el);
    });
    expect(playSpy).not.toHaveBeenCalled();
  });
});

describe("usePlayer with a place to start", () => {
  const loaded = (el: HTMLVideoElement) =>
    act(() => {
      fireEvent.loadedMetadata(el);
    });

  it("shows the place, and goes there once the file has loaded", () => {
    const { el } = setup({ startAt: 90 });
    expect(player.position).toBe(90);
    set(el, "currentTime", 0);
    loaded(el);
    expect(el.currentTime).toBe(90);
    // Loading again, as after an error, keeps to where playback is by then.
    set(el, "currentTime", 300);
    loaded(el);
    expect(el.currentTime).toBe(300);
  });

  it("gives way to a seek made before the file has loaded", () => {
    const { el } = setup({ startAt: 90 });
    set(el, "currentTime", 0);
    act(() => player.seek(20));
    loaded(el);
    expect(el.currentTime).toBe(20);
  });

  it("asks a converted stream for the place", () => {
    const { el } = setup({ remuxed: true, startAt: 90.6 });
    expect(el.getAttribute("src")).toBe(withStreamSeek(SRC, 90));
    timeupdate(el, 5);
    expect(player.position).toBe(95);
  });

  it("asks for it also when the file turns out to be converted", () => {
    const { el, rerender } = setup({ startAt: 90 });
    rerender({ remuxed: true, startAt: 90 });
    expect(el.getAttribute("src")).toBe(withStreamSeek(SRC, 90));
  });

  it("does not move a playing file when the place changes", () => {
    const { el, rerender } = setup({ startAt: 90 });
    timeupdate(el, 120);
    rerender({ startAt: 30 });
    expect(player.position).toBe(120);
  });

  it("starts the next file from the beginning without one", () => {
    const { el, rerender } = setup({ startAt: 90 });
    rerender({ src: OTHER, startAt: undefined });
    expect(player.position).toBe(0);
    set(el, "currentTime", 0);
    loaded(el);
    expect(el.currentTime).toBe(0);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  DEFAULT_SEEK_OFFSET,
  POSITION_DRIFT_SEC,
  controlMediaSession,
  mediaSessionOwner,
  subscribeMediaSession,
  useMediaSession,
  type MediaSessionActions,
  type MediaSessionItem,
} from "@/hooks/useMediaSession";

/** A stand-in for Chromium's navigator.mediaSession. */
function stubSession() {
  const handlers = new Map<string, MediaSessionActionHandler>();
  const session = {
    metadata: null as {
      title: string;
      artist: string;
      album: string;
      artwork: { src: string }[];
    } | null,
    playbackState: "none" as MediaSessionPlaybackState,
    position: null as MediaPositionState | null,
    setActionHandler: vi.fn(
      (action: string, handler: MediaSessionActionHandler | null) => {
        if (handler) handlers.set(action, handler);
        else handlers.delete(action);
      },
    ),
    setPositionState: vi.fn((state?: MediaPositionState) => {
      session.position = state ?? null;
    }),
  };
  Object.defineProperty(navigator, "mediaSession", {
    value: session,
    configurable: true,
  });
  return {
    session,
    /** Press an OS control. */
    fire(action: string, details: Partial<MediaSessionActionDetails> = {}) {
      const h = handlers.get(action);
      if (!h) throw new Error(`no handler for ${action}`);
      h({ action, ...details } as MediaSessionActionDetails);
    },
    has: (action: string) => handlers.has(action),
  };
}

class FakeMediaMetadata {
  title: string;
  artist: string;
  album: string;
  artwork: { src: string }[];
  constructor(init: MediaMetadataInit) {
    this.title = init.title ?? "";
    this.artist = init.artist ?? "";
    this.album = init.album ?? "";
    this.artwork = (init.artwork ?? []).map((a) => ({ src: a.src }));
  }
}

function item(over: Partial<MediaSessionItem> = {}): MediaSessionItem {
  return {
    title: "song.mp3",
    artist: "Music/Album",
    artwork: "http://127.0.0.1:1/ws/a/thumb/1",
    playing: true,
    duration: 200,
    position: () => 30,
    ...over,
  };
}

function actions(over: Partial<MediaSessionActions> = {}): MediaSessionActions {
  return { play: vi.fn(), pause: vi.fn(), seekTo: vi.fn(), ...over };
}

type Props = { item: MediaSessionItem | null; actions: MediaSessionActions };

function mount(props: Props) {
  return renderHook((p: Props) => useMediaSession(p.item, p.actions), {
    initialProps: props,
  });
}

let stub: ReturnType<typeof stubSession>;

beforeEach(() => {
  stub = stubSession();
  vi.stubGlobal("MediaMetadata", FakeMediaMetadata);
});

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "mediaSession");
});

describe("useMediaSession", () => {
  it("shows the item's metadata, state and position", () => {
    mount({ item: item(), actions: actions() });
    expect(stub.session.metadata).toEqual({
      title: "song.mp3",
      artist: "Music/Album",
      album: "",
      artwork: [{ src: "http://127.0.0.1:1/ws/a/thumb/1" }],
    });
    expect(stub.session.playbackState).toBe("playing");
    expect(stub.session.position).toEqual({
      duration: 200,
      position: 30,
      playbackRate: 1,
    });
  });

  it("shows no artwork and no position where there is none", () => {
    mount({
      item: item({ artwork: null, duration: null }),
      actions: actions(),
    });
    expect(stub.session.metadata?.artwork).toEqual([]);
    expect(stub.session.position).toBeNull();
  });

  it("follows play/pause and keeps the position inside the duration", () => {
    const a = actions();
    const { rerender } = mount({ item: item(), actions: a });
    rerender({
      item: item({ playing: false, position: () => 250 }),
      actions: a,
    });
    expect(stub.session.playbackState).toBe("paused");
    expect(stub.session.position?.position).toBe(200);
  });

  it("routes the OS controls to the item's actions", () => {
    const a = actions({ previous: vi.fn(), next: vi.fn() });
    mount({ item: item(), actions: a });
    stub.fire("play");
    stub.fire("pause");
    stub.fire("seekto", { seekTime: 42 });
    stub.fire("seekforward", {});
    stub.fire("seekbackward", { seekOffset: 5 });
    stub.fire("previoustrack");
    stub.fire("nexttrack");
    expect(a.play).toHaveBeenCalledOnce();
    expect(a.pause).toHaveBeenCalledOnce();
    expect(a.seekTo).toHaveBeenNthCalledWith(1, 42);
    expect(a.seekTo).toHaveBeenNthCalledWith(2, 30 + DEFAULT_SEEK_OFFSET);
    expect(a.seekTo).toHaveBeenNthCalledWith(3, 25);
    expect(a.previous).toHaveBeenCalledOnce();
    expect(a.next).toHaveBeenCalledOnce();
  });

  it("shows the new position right after an OS seek, before anything re-renders", () => {
    // A video's host does not re-render when it seeks, and the element may
    // still report the old time while the seek is in flight: the position
    // shown is the one asked for.
    mount({ item: item({ position: () => 30 }), actions: actions() });
    stub.fire("seekto", { seekTime: 120 });
    expect(stub.session.position).toEqual({
      duration: 200,
      position: 120,
      playbackRate: 1,
    });
    stub.fire("seekforward", { seekOffset: 10 });
    expect(stub.session.position?.position).toBe(40);
    stub.fire("seekbackward", { seekOffset: 50 });
    expect(stub.session.position?.position).toBe(0);
  });

  it("re-reads the position and rate on refresh, without a render", () => {
    // A video's host learns of a seek or a speed change from the player,
    // not from a render of its own.
    let at = 30;
    let rate = 1;
    const { result } = mount({
      item: item({ position: () => at, playbackRate: () => rate }),
      actions: actions(),
    });
    at = 90;
    rate = 2;
    act(() => result.current());
    expect(stub.session.position).toEqual({
      duration: 200,
      position: 90,
      playbackRate: 2,
    });
  });

  it("writes the position only when it strays from where the OS ran it on to", () => {
    // A player renders on each timeupdate; writing the position each time
    // makes Android redraw the whole notification (#890).
    vi.useFakeTimers();
    try {
      vi.setSystemTime(0);
      const a = actions();
      const { rerender } = mount({
        item: item({ position: () => 30 }),
        actions: a,
      });
      const writes = () => stub.session.setPositionState.mock.calls.length;
      const first = writes();
      // Four seconds of playback, rendered every quarter second.
      for (let ms = 250; ms <= 4000; ms += 250) {
        vi.setSystemTime(ms);
        rerender({
          item: item({ position: () => 30 + ms / 1000 }),
          actions: a,
        });
      }
      expect(writes()).toBe(first);

      // Stalled while buffering: written once it is a second behind.
      vi.setSystemTime(4000 + (POSITION_DRIFT_SEC + 0.5) * 1000);
      rerender({ item: item({ position: () => 34 }), actions: a });
      expect(writes()).toBe(first + 1);
      expect(stub.session.position?.position).toBe(34);

      // A pause is written at once, and a paused clock does not run on.
      rerender({
        item: item({ playing: false, position: () => 34 }),
        actions: a,
      });
      expect(writes()).toBe(first + 2);
      expect(stub.session.playbackState).toBe("paused");
      vi.setSystemTime(60_000);
      rerender({
        item: item({ playing: false, position: () => 34 }),
        actions: a,
      });
      expect(writes()).toBe(first + 2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("registers no seek or track handlers the item does not offer", () => {
    mount({ item: item(), actions: actions({ seekTo: undefined }) });
    expect(stub.has("play")).toBe(true);
    expect(stub.has("pause")).toBe(true);
    for (const action of [
      "seekto",
      "seekbackward",
      "seekforward",
      "previoustrack",
      "nexttrack",
    ])
      expect(stub.has(action)).toBe(false);
  });

  it("runs the actions passed on the latest render", () => {
    const first = actions();
    const second = actions();
    const { rerender } = mount({ item: item(), actions: first });
    rerender({ item: item(), actions: second });
    stub.fire("pause");
    expect(first.pause).not.toHaveBeenCalled();
    expect(second.pause).toHaveBeenCalledOnce();
  });

  it("clears the session when the item goes away", () => {
    const a = actions({ next: vi.fn() });
    const { rerender } = mount({ item: item(), actions: a });
    expect(stub.has("nexttrack")).toBe(true);
    rerender({ item: null, actions: a });
    expect(stub.session.metadata).toBeNull();
    expect(stub.session.playbackState).toBe("none");
    expect(stub.has("play")).toBe(false);
    expect(stub.has("nexttrack")).toBe(false);
  });

  it("clears the session when the player unmounts", () => {
    const { unmount } = mount({ item: item(), actions: actions() });
    expect(stub.session.metadata).not.toBeNull();
    unmount();
    expect(stub.session.metadata).toBeNull();
    expect(stub.session.playbackState).toBe("none");
  });

  describe("handing over between players", () => {
    it("goes to the player that started last, and back when it leaves", () => {
      const barActions = actions();
      const bar = mount({
        item: item({ title: "bar.mp3" }),
        actions: barActions,
      });
      const videoActions = actions();
      const video = mount({
        item: item({ title: "clip.mp4", playing: false }),
        actions: videoActions,
      });
      // Opened paused: the playing bar keeps the session.
      expect(stub.session.metadata?.title).toBe("bar.mp3");

      // The video starts and the bar yields its sound.
      video.rerender({
        item: item({ title: "clip.mp4", playing: true }),
        actions: videoActions,
      });
      bar.rerender({
        item: item({ title: "bar.mp3", playing: false }),
        actions: barActions,
      });
      expect(stub.session.metadata?.title).toBe("clip.mp4");
      expect(stub.session.playbackState).toBe("playing");
      // The paused bar keeps re-rendering without taking the session back.
      stub.fire("pause");
      expect(videoActions.pause).toHaveBeenCalledOnce();
      expect(barActions.pause).not.toHaveBeenCalled();

      // The bar starts again: the paused video no longer owns the controls.
      video.rerender({
        item: item({ title: "clip.mp4", playing: false }),
        actions: videoActions,
      });
      bar.rerender({
        item: item({ title: "bar.mp3", playing: true }),
        actions: barActions,
      });
      expect(stub.session.metadata?.title).toBe("bar.mp3");
      stub.fire("pause");
      expect(barActions.pause).toHaveBeenCalledOnce();
      expect(videoActions.pause).toHaveBeenCalledOnce();

      // The video takes it once more, then closes: back to the paused bar.
      act(() => {
        video.rerender({
          item: item({ title: "clip.mp4", playing: true }),
          actions: videoActions,
        });
      });
      expect(stub.session.metadata?.title).toBe("clip.mp4");
      video.unmount();
      expect(stub.session.metadata?.title).toBe("bar.mp3");
      bar.unmount();
      expect(stub.session.metadata).toBeNull();
    });
  });

  it("does nothing where the platform has no media session", () => {
    Reflect.deleteProperty(navigator, "mediaSession");
    expect(() => mount({ item: item(), actions: actions() })).not.toThrow();
  });

  it("hands the owner to a paired phone, even with no session", () => {
    Reflect.deleteProperty(navigator, "mediaSession");
    const listener = vi.fn();
    const stop = subscribeMediaSession(listener);
    const first = actions();
    const second = actions({ next: vi.fn() });
    const a = mount({ item: item({ title: "a.mp3" }), actions: first });
    const b = mount({ item: item({ title: "b.mp3" }), actions: second });
    expect(mediaSessionOwner()?.item.title).toBe("b.mp3");
    expect(listener).toHaveBeenCalled();

    controlMediaSession({ type: "pause" });
    controlMediaSession({ type: "next" });
    expect(second.pause).toHaveBeenCalledOnce();
    expect(second.next).toHaveBeenCalledOnce();
    expect(first.pause).not.toHaveBeenCalled();

    listener.mockClear();
    controlMediaSession({ type: "seek", position: 42 });
    expect(second.seekTo).toHaveBeenCalledWith(42);
    // The time asked for, before the player reports it.
    expect(listener).toHaveBeenCalledWith(42);

    b.unmount();
    expect(mediaSessionOwner()?.item.title).toBe("a.mp3");
    a.unmount();
    expect(mediaSessionOwner()).toBeNull();
    stop();
  });

  it("a command the owner does not offer does nothing", () => {
    const a = actions({ seekTo: undefined });
    const { unmount } = mount({ item: item(), actions: a });
    expect(() => {
      controlMediaSession({ type: "previous" });
      controlMediaSession({ type: "seek", position: 3 });
    }).not.toThrow();
    unmount();
    expect(() => controlMediaSession({ type: "play" })).not.toThrow();
  });
});

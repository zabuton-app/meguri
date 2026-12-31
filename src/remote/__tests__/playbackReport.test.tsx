import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { PlaybackReport } from "@shared/ipc/schema";
import {
  useMediaSession,
  type MediaSessionActions,
  type MediaSessionItem,
} from "@/hooks/useMediaSession";
import { setMuted, setVolume } from "@/hooks/useVolume";
import {
  readPlaybackReport,
  reportChanged,
  startPlaybackReport,
} from "../playbackReport";

type Props = { item: MediaSessionItem | null; actions: MediaSessionActions };

const actions = (over: Partial<MediaSessionActions> = {}) => ({
  play: vi.fn(),
  pause: vi.fn(),
  seekTo: vi.fn(),
  ...over,
});

function item(over: Partial<MediaSessionItem> = {}): MediaSessionItem {
  return {
    title: "clip.mp4",
    playing: true,
    duration: 100,
    position: () => 10,
    file: { workspaceId: "a", fileId: 3, kind: "video" },
    ...over,
  };
}

function mount(props: Props) {
  return renderHook((p: Props) => useMediaSession(p.item, p.actions), {
    initialProps: props,
  });
}

let unmount: (() => void) | null = null;
afterEach(() => {
  unmount?.();
  unmount = null;
  act(() => {
    setVolume(1);
    setMuted(false);
  });
});

describe("readPlaybackReport", () => {
  it("reports nothing playing, with the volume", () => {
    act(() => setVolume(0.3));
    expect(readPlaybackReport(undefined, 5)).toEqual({
      file: null,
      title: null,
      playing: false,
      position: null,
      at: 5,
      rate: 1,
      duration: null,
      canSeek: false,
      hasPrevious: false,
      hasNext: false,
      volume: 0.3,
      muted: false,
    });
  });

  it("reports the session's owner and what it offers", () => {
    ({ unmount } = mount({
      item: item({ playbackRate: () => 2 }),
      actions: actions({ next: vi.fn() }),
    }));
    expect(readPlaybackReport(undefined, 5)).toEqual({
      file: { workspaceId: "a", fileId: 3, kind: "video" },
      title: "clip.mp4",
      playing: true,
      position: 10,
      at: 5,
      rate: 2,
      duration: 100,
      canSeek: true,
      hasPrevious: false,
      hasNext: true,
      volume: 1,
      muted: false,
    });
  });

  it("keeps the numbers to what main accepts", () => {
    ({ unmount } = mount({
      item: item({
        duration: Number.NaN,
        position: () => -3,
        playbackRate: () => Number.POSITIVE_INFINITY,
        title: "x".repeat(2000),
      }),
      actions: actions({ seekTo: undefined }),
    }));
    const r = readPlaybackReport();
    expect(r).toMatchObject({ duration: null, position: 0, rate: 1 });
    expect(r.title).toHaveLength(1024);
    expect(r.canSeek).toBe(false);
  });
});

describe("reportChanged", () => {
  const base: PlaybackReport = {
    ...readPlaybackReport(undefined, 0),
    playing: true,
    position: 10,
    duration: 100,
  };
  it("leaves out a position that runs on as expected", () => {
    expect(reportChanged(base, { ...base, position: 12, at: 2_000 })).toBe(
      false,
    );
    expect(reportChanged(base, { ...base, position: 30, at: 2_000 })).toBe(
      true,
    );
  });

  it("sends any other change", () => {
    expect(reportChanged(null, base)).toBe(true);
    expect(reportChanged(base, { ...base, playing: false })).toBe(true);
    expect(reportChanged(base, { ...base, volume: 0.5 })).toBe(true);
    expect(reportChanged(base, { ...base, position: null })).toBe(true);
  });
});

describe("startPlaybackReport", () => {
  it("reports at once, on a change and on the volume, not on every render", () => {
    const send = vi.fn<(r: PlaybackReport) => Promise<void>>(() =>
      Promise.resolve(),
    );
    const stop = startPlaybackReport(send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.lastCall?.[0].file).toBeNull();

    const a = actions();
    const hook = mount({ item: item(), actions: a });
    unmount = hook.unmount;
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.lastCall?.[0]).toMatchObject({ playing: true });

    hook.rerender({ item: item(), actions: a });
    expect(send).toHaveBeenCalledTimes(2);

    hook.rerender({ item: item({ playing: false }), actions: a });
    expect(send).toHaveBeenCalledTimes(3);

    act(() => setVolume(0.2));
    expect(send).toHaveBeenCalledTimes(4);
    expect(send.mock.lastCall?.[0].volume).toBe(0.2);

    stop();
    act(() => setVolume(0.5));
    expect(send).toHaveBeenCalledTimes(4);
  });
});

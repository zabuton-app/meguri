import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type {
  FileDetail,
  RemotePlaybackCommandEvent,
} from "@shared/ipc/schema";
import { useMediaSession } from "@/hooks/useMediaSession";
import { getVolume, setMuted, setVolume } from "@/hooks/useVolume";
import { holdBarSession } from "@/audio/barSession";
import { PLAY_NOW } from "@/lib/fileHref";
import { runPlaybackCommand } from "../playbackCommand";

function targets(file: FileDetail | null = null) {
  return {
    navigate: vi.fn(),
    audio: { play: vi.fn() },
    fileGet: vi.fn(() => Promise.resolve(file)),
  };
}

const run = (
  command: RemotePlaybackCommandEvent["command"],
  t: ReturnType<typeof targets>,
) => act(() => runPlaybackCommand({ command, device: "Pixel" }, t));

afterEach(() => {
  act(() => {
    setVolume(1);
    setMuted(false);
  });
});

describe("runPlaybackCommand", () => {
  it("opens a video's detail view at the time asked for", async () => {
    const t = targets();
    await run(
      {
        type: "play_file",
        file: { workspaceId: "a b", fileId: 4 },
        position: 12.5,
        kind: "video",
      },
      t,
    );
    expect(t.navigate).toHaveBeenCalledWith("/file/4?ws=a+b&t=12.5", {
      state: PLAY_NOW,
    });
    await run(
      {
        type: "play_file",
        file: { workspaceId: "a", fileId: 4 },
        kind: "video",
      },
      t,
    );
    expect(t.navigate).toHaveBeenLastCalledWith("/file/4?ws=a", {
      state: PLAY_NOW,
    });
  });

  it("plays audio in the bar from the time asked for", async () => {
    const file = { id: 9, kind: "audio", relPath: "a.mp3" } as FileDetail;
    const t = targets(file);
    await run(
      {
        type: "play_file",
        file: { workspaceId: "a", fileId: 9 },
        position: 30,
        kind: "audio",
      },
      t,
    );
    expect(t.fileGet).toHaveBeenCalledWith(9, "a");
    expect(t.audio.play).toHaveBeenCalledWith(
      { ...file, workspaceId: "a" },
      "a",
      { startAt: 30 },
    );
    expect(t.navigate).not.toHaveBeenCalled();
  });

  it("opens audio's detail view while the playlist player hides the bar", async () => {
    const release = holdBarSession();
    const t = targets();
    await run(
      {
        type: "play_file",
        file: { workspaceId: "a", fileId: 9 },
        position: 30,
        kind: "audio",
      },
      t,
    );
    release();
    expect(t.navigate).toHaveBeenCalledWith("/file/9?ws=a&t=30", {
      state: PLAY_NOW,
    });
    expect(t.audio.play).not.toHaveBeenCalled();
  });

  it("plays nothing for a file that is gone", async () => {
    const t = targets(null);
    await run(
      {
        type: "play_file",
        file: { workspaceId: "a", fileId: 9 },
        kind: "audio",
      },
      t,
    );
    expect(t.audio.play).not.toHaveBeenCalled();
  });

  it("sets the app's volume and mute", async () => {
    const t = targets();
    await run({ type: "volume", volume: 0.25 }, t);
    expect(getVolume()).toEqual({ volume: 0.25, muted: false });
    await run({ type: "muted", muted: true }, t);
    expect(getVolume()).toEqual({ volume: 0.25, muted: true });
  });

  it("drives the media session's owner", async () => {
    const a = { play: vi.fn(), pause: vi.fn(), seekTo: vi.fn() };
    const { unmount } = renderHook(() =>
      useMediaSession(
        { title: "x", playing: true, duration: 10, position: () => 1 },
        a,
      ),
    );
    const t = targets();
    await run({ type: "pause" }, t);
    await run({ type: "play" }, t);
    await run({ type: "seek", position: 7 }, t);
    expect(a.pause).toHaveBeenCalledOnce();
    expect(a.play).toHaveBeenCalledOnce();
    expect(a.seekTo).toHaveBeenCalledWith(7);
    unmount();
  });
});

import { describe, expect, it, vi } from "vitest";
import type { PlaybackReport } from "../../../shared/ipc/schema.js";
import { createRemotePlayback } from "../playback.js";

const report: PlaybackReport = {
  file: { workspaceId: "a", fileId: 7, kind: "video" },
  title: "clip.mp4",
  playing: true,
  position: 10,
  at: 1_000,
  rate: 1.5,
  duration: 60,
  canSeek: true,
  hasPrevious: false,
  hasNext: true,
  volume: 0.4,
  muted: false,
};

function setup() {
  let now = 1_000;
  const emit = vi.fn();
  const reveal = vi.fn();
  const playback = createRemotePlayback({ emit, reveal, now: () => now });
  return { playback, emit, reveal, setNow: (n: number) => (now = n) };
}

describe("createRemotePlayback", () => {
  it("has nothing to show or drive before the first report", () => {
    const { playback, emit } = setup();
    expect(playback.state(["a"])).toBeNull();
    expect(playback.command({ type: "pause" }, "Pixel")).toBeNull();
    expect(emit).not.toHaveBeenCalled();
  });

  it("runs a playing position on at its rate, up to the length", () => {
    const { playback, setNow } = setup();
    playback.report(report);
    setNow(3_000);
    expect(playback.state(["a"])).toMatchObject({
      position: 13,
      at: 3_000,
      seq: 1,
      hidden: false,
      title: "clip.mp4",
    });
    setNow(1_000_000);
    expect(playback.state(["a"])?.position).toBe(60);
  });

  it("leaves a paused position where it is", () => {
    const { playback, setNow } = setup();
    playback.report({ ...report, playing: false });
    setNow(9_000);
    expect(playback.state(["a"])?.position).toBe(10);
  });

  it("counts every report", () => {
    const { playback } = setup();
    playback.report(report);
    playback.report({ ...report, playing: false });
    expect(playback.state(["a"])?.seq).toBe(2);
  });

  it("does not name a file outside the shared workspaces", () => {
    const { playback } = setup();
    playback.report(report);
    expect(playback.state(["b"])).toMatchObject({
      file: null,
      title: null,
      hidden: true,
      playing: true,
      canSeek: true,
    });
  });

  it("shows nothing playing as not hidden", () => {
    const { playback } = setup();
    playback.report({ ...report, file: null, title: null, position: null });
    expect(playback.state([])).toMatchObject({ file: null, hidden: false });
  });

  it("forgets the state when the renderer goes away", () => {
    const { playback } = setup();
    playback.report(report);
    playback.reset();
    expect(playback.state(["a"])).toBeNull();
    expect(playback.command({ type: "play" }, "Pixel")).toBeNull();
  });

  it("brings the window up for a video only", () => {
    const { playback, emit, reveal } = setup();
    playback.report(report);
    const file = { workspaceId: "a", fileId: 7 };
    expect(
      playback.command({ type: "play_file", file, kind: "audio" }, "Pixel"),
    ).toBe(1);
    playback.report(report);
    // The seq it was sent at.
    expect(playback.command({ type: "pause" }, "Pixel")).toBe(2);
    expect(reveal).not.toHaveBeenCalled();
    playback.command({ type: "play_file", file, kind: "video" }, "Pixel");
    expect(reveal).toHaveBeenCalledOnce();
    expect(emit).toHaveBeenLastCalledWith({
      command: { type: "play_file", file, kind: "video" },
      device: "Pixel",
    });
  });
});

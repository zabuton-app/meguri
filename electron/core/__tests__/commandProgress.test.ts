// Reading ffmpeg's -progress output (#746).
import { describe, expect, it } from "vitest";
import {
  FfmpegProgress,
  progressShare,
  withProgressArgs,
} from "../commands/progress.js";

describe("withProgressArgs", () => {
  it("puts the progress options before the command's own", () => {
    expect(withProgressArgs(["-i", "a.mp4", "b.mov"])).toEqual([
      "-progress",
      "pipe:1",
      "-nostats",
      "-i",
      "a.mp4",
      "b.mov",
    ]);
  });

  it("leaves a command that asks for progress itself as it is", () => {
    expect(withProgressArgs(["-progress", "log.txt", "-i", "a"])).toBeNull();
  });
});

describe("FfmpegProgress", () => {
  it("reads out_time_us, across chunks and before N/A is replaced", () => {
    const seen: number[] = [];
    const progress = new FfmpegProgress((s) => seen.push(s));
    progress.push(Buffer.from("frame=1\nout_time_us=N/A\nout_time_us=15"));
    progress.push(
      Buffer.from("00000\r\nprogress=continue\nout_time_ms=3000000\n"),
    );
    expect(seen).toEqual([1.5, 3]);
  });
});

describe("progressShare", () => {
  it("is the share of the duration, kept between 0 and 1", () => {
    expect(progressShare(5, 10)).toBe(0.5);
    expect(progressShare(12, 10)).toBe(1);
    expect(progressShare(-1, 10)).toBe(0);
  });
});

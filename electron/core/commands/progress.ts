// How far an ffmpeg run has got (#746). With `-progress pipe:1`, ffmpeg writes
// "key=value" lines to stdout every half second or so; out_time_us is how much
// of the output it has written, in microseconds. Divided by the input's
// duration, it is the share done.

/** The arguments that make ffmpeg report progress on stdout, put before the
 *  command's own, unless the command already asks for progress itself. */
export function withProgressArgs(args: string[]): string[] | null {
  if (args.includes("-progress")) return null;
  return ["-progress", "pipe:1", "-nostats", ...args];
}

/** Reads ffmpeg's progress lines from stdout chunks, calling `onTime` with
 *  the seconds written so far whenever they move. */
export class FfmpegProgress {
  private partial = "";

  constructor(private readonly onTime: (seconds: number) => void) {}

  push(chunk: Buffer): void {
    const lines = (this.partial + chunk.toString("utf8")).split("\n");
    this.partial = lines.pop() ?? "";
    for (const line of lines) {
      const [key, value] = line.trim().split("=", 2);
      // "out_time_ms" is microseconds too (an old misnomer), so either does;
      // both are "N/A" before the first frame.
      if (key !== "out_time_us" && key !== "out_time_ms") continue;
      const us = Number(value);
      if (Number.isFinite(us) && us >= 0) this.onTime(us / 1_000_000);
    }
  }
}

/** The share done, 0 to 1, of an input `duration` seconds long. */
export function progressShare(seconds: number, duration: number): number {
  return Math.min(1, Math.max(0, seconds / duration));
}

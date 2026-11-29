// Starts a command's program and waits for it to end. Never through a shell:
// the arguments reach the program as they are, so no file name can change
// what runs.
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";

/** How long to wait for the program's output once it has exited. "close"
 *  comes only when everything holding its stdout and stderr has let go, and a
 *  helper a script left running in the background may never. */
const EXIT_DRAIN_MS = 1_000;

/** How much of what the program prints is kept, for showing why it failed. */
export const OUTPUT_TAIL_BYTES = 64 * 1024;

export interface ProcessResult {
  /** The exit code, or null when a signal ended it. */
  code: number | null;
  signal: NodeJS.Signals | null;
  /** The end of stdout and stderr, interleaved as they came. */
  output: string;
}

/** The last `limit` bytes of a stream of chunks. */
export class OutputTail {
  private chunks: Buffer[] = [];
  private size = 0;

  constructor(private readonly limit: number) {}

  push(chunk: Buffer): void {
    this.chunks.push(chunk);
    this.size += chunk.length;
    while (this.size - this.chunks[0].length >= this.limit) {
      this.size -= this.chunks.shift()!.length;
    }
  }

  toString(): string {
    const all = Buffer.concat(this.chunks);
    return all.subarray(Math.max(0, all.length - this.limit)).toString("utf8");
  }
}

/**
 * Runs `program` with `args` until it exits. Aborting `signal` stops it and
 * every process it started (a script running its own ffmpeg), and the promise
 * then resolves with how it ended. Rejects when the program cannot be started
 * at all (missing, not executable).
 */
export function runProcess(
  program: string,
  args: string[],
  options: {
    cwd: string;
    signal: AbortSignal;
    /** Takes stdout instead of the kept output: for a program that reports
     *  its progress there (ffmpeg's -progress pipe:1), which is no use for
     *  showing why it failed. */
    stdout?: (chunk: Buffer) => void;
  },
): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    if (options.signal.aborted) {
      resolve({ code: null, signal: "SIGKILL", output: "" });
      return;
    }
    let child: ChildProcess;
    try {
      child = spawn(program, args, {
        cwd: options.cwd,
        // Nothing to answer a prompt (ffmpeg's "Overwrite? [y/N]") with, so a
        // program that asks ends instead of waiting forever.
        stdio: ["ignore", "pipe", "pipe"],
        // Its own process group on POSIX, so stopping it reaches its children.
        detached: process.platform !== "win32",
        windowsHide: true,
      });
    } catch (e) {
      // Node refuses some programs outright (a .bat or .cmd file on Windows).
      reject(e instanceof Error ? e : new Error(String(e)));
      return;
    }
    const tail = new OutputTail(OUTPUT_TAIL_BYTES);
    const stdout = options.stdout ?? ((chunk: Buffer) => tail.push(chunk));
    child.stdout?.on("data", stdout);
    child.stderr?.on("data", (chunk: Buffer) => tail.push(chunk));
    const stop = () => killTree(child);
    options.signal.addEventListener("abort", stop, { once: true });
    let settled = false;
    child.once("error", (e) => {
      if (settled) return;
      settled = true;
      options.signal.removeEventListener("abort", stop);
      reject(e instanceof Error ? e : new Error(String(e)));
    });
    const finish = (code: number | null, signal: NodeJS.Signals | null) => {
      if (settled) return;
      settled = true;
      options.signal.removeEventListener("abort", stop);
      resolve({ code, signal, output: tail.toString() });
    };
    child.once("close", finish);
    child.once("exit", (code, signal) => {
      // Normally "close" follows at once, with the last of the output.
      setTimeout(() => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        finish(code, signal);
      }, EXIT_DRAIN_MS).unref();
    });
  });
}

/** Ends `child` and everything it started, at once: the run is cancelled and
 *  its output discarded, so there is nothing to let it finish cleanly for. */
function killTree(child: ChildProcess): void {
  const pid = child.pid;
  if (pid === undefined) return;
  if (process.platform === "win32") {
    const taskkill = path.join(
      process.env.SystemRoot ?? "C:\\Windows",
      "System32",
      "taskkill.exe",
    );
    const killer = spawn(taskkill, ["/pid", String(pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
    // Without taskkill, the program itself at least.
    killer.once("error", () => child.kill());
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // The group is gone already.
  }
}

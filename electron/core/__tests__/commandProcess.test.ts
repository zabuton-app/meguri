// Starting a command's program (#743), with the test runtime's own Node as the
// program: no shell, nothing on stdin, and cancelling stops what it started.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { OutputTail, runProcess } from "../commands/process.js";

const NODE = process.execPath;
let dir = "";

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-command-process-"));
});

afterEach(() => {
  // Windows can hold the folder for a moment after a process that ran in it
  // has ended (EPERM/EBUSY); rmSync retries those itself.
  fs.rmSync(dir, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 100,
  });
});

function run(
  script: string,
  args: string[] = [],
  signal = new AbortController().signal,
) {
  return runProcess(NODE, ["-e", script, ...args], { cwd: dir, signal });
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitFor(check: () => boolean, ms = 5_000): Promise<void> {
  const until = Date.now() + ms;
  while (!check()) {
    if (Date.now() > until) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
}

describe("runProcess", () => {
  it("passes arguments as they are, in the given folder", async () => {
    const tricky = 'a b; echo $HOME `x` "q" & | > *';
    const result = await run(
      "process.stdout.write(JSON.stringify([process.argv[1], process.cwd()]))",
      [tricky],
    );
    expect(result.code).toBe(0);
    expect(JSON.parse(result.output)).toEqual([tricky, fs.realpathSync(dir)]);
  });

  it("reports the exit code and what it printed on both streams", async () => {
    const result = await run(
      "process.stdout.write('out ');process.stderr.write('err');process.exit(3)",
    );
    expect(result.code).toBe(3);
    expect(result.output).toContain("out");
    expect(result.output).toContain("err");
  });

  it("gives the program nothing to read, so a prompt does not wait", async () => {
    const result = await run(
      "process.stdin.on('data',()=>{}).on('end',()=>process.exit(7))",
    );
    expect(result.code).toBe(7);
  });

  it("rejects a program that does not exist", async () => {
    await expect(
      runProcess(path.join(dir, "missing"), [], {
        cwd: dir,
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("stops the program and what it started when cancelled", async () => {
    const pidFile = path.join(dir, "child.pid");
    const controller = new AbortController();
    // A child that would outlive its parent, as a script's ffmpeg would.
    const script = `
      const { spawn } = require("node:child_process");
      const child = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: "ignore" });
      require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(child.pid));
      setInterval(() => {}, 1000);
    `;
    const running = run(script, [], controller.signal);
    await waitFor(
      () => fs.existsSync(pidFile) && fs.readFileSync(pidFile, "utf8") !== "",
    );
    const childPid = Number(fs.readFileSync(pidFile, "utf8"));
    controller.abort();
    const result = await running;
    expect(result.code).not.toBe(0);
    await waitFor(() => !alive(childPid));
  });

  it("ends when the program exits, though something it left holds its output (#758)", async () => {
    const pidFile = path.join(dir, "helper.pid");
    // A script that starts a helper in the background, sharing its stdout
    // and stderr, and exits: "close" would wait for the helper.
    const script = `
      const { spawn } = require("node:child_process");
      const helper = spawn(process.execPath, ["-e", "setTimeout(()=>{},20000)"], { stdio: "inherit", detached: true });
      helper.unref();
      require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(helper.pid));
      process.stdout.write("started");
      process.exit(3);
    `;
    const started = Date.now();
    const result = await run(script);
    const helperPid = Number(fs.readFileSync(pidFile, "utf8"));
    try {
      expect(result.code).toBe(3);
      expect(result.output).toContain("started");
      expect(Date.now() - started).toBeLessThan(10_000);
    } finally {
      try {
        process.kill(helperPid);
      } catch {
        // Gone already.
      }
      // It runs in the test's folder: on Windows the folder cannot be removed
      // until the helper has really ended, which comes a moment after kill.
      await waitFor(() => !alive(helperPid));
    }
  });

  it("does not start when already cancelled", async () => {
    const controller = new AbortController();
    controller.abort();
    const marker = path.join(dir, "ran");
    await run(
      `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "")`,
      [],
      controller.signal,
    );
    expect(fs.existsSync(marker)).toBe(false);
  });
});

describe("OutputTail", () => {
  it("keeps the last bytes only", () => {
    const tail = new OutputTail(5);
    tail.push(Buffer.from("abc"));
    tail.push(Buffer.from("defg"));
    expect(tail.toString()).toBe("cdefg");
  });
});

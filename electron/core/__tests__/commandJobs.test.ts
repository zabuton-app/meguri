// The command queue (#743): one run at a time, a request refused as a whole,
// cancelling, removing a workspace and quitting, and what a run leaves behind.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  KEPT_FINISHED_JOBS,
  type Command,
  type CommandJob,
} from "../../../shared/commands.js";
import {
  CommandJobs,
  CommandRequestError,
  type CommandJobsDeps,
  type CommandTarget,
} from "../commands/jobs.js";
import type { ProcessResult } from "../commands/process.js";

let dir = "";

beforeEach(() => {
  // Canonical, as the app's paths are (resolvePath gives the checked real
  // path, and the output folder is written to by its real path): macOS's
  // temporary folder sits behind a link.
  const made = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-command-jobs-"));
  dir =
    process.platform === "darwin"
      ? fs.realpathSync.native(made)
      : fs.realpathSync(made);
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const CONVERT: Command = {
  id: "convert",
  name: "Convert",
  program: "{ffmpeg}",
  args: ["-i", "{path}", "{output:.mov}"],
  run: "each",
  kinds: ["video"],
};
const ALL: Command = {
  id: "all",
  name: "All",
  program: "/opt/tool",
  args: ["{paths}"],
  run: "all",
  kinds: ["video", "image"],
};

interface Call {
  program: string;
  args: string[];
  signal: AbortSignal;
  stdout?: (chunk: Buffer) => void;
  finish: (result: Partial<ProcessResult>) => void;
}

/** A queue whose program runs are held until the test finishes them. */
function setup(over: Partial<CommandJobsDeps> = {}) {
  const calls: Call[] = [];
  const events: CommandJob[] = [];
  const batches: CommandJob[][] = [];
  const kinds: Record<number, "video" | "image"> = {
    1: "video",
    2: "video",
    3: "image",
  };
  const fileOf = (t: CommandTarget) =>
    path.join(dir, `${t.workspaceId}-${t.fileId}.mp4`);
  const jobs = new CommandJobs({
    command: (id) => [CONVERT, ALL].find((c) => c.id === id),
    describe: (t) =>
      kinds[t.fileId]
        ? { kind: kinds[t.fileId], name: path.basename(fileOf(t)) }
        : null,
    resolvePath: async (t) => fileOf(t),
    bundledPath: (p) =>
      p === "{ffmpeg}" ? "/bundled/ffmpeg" : "/bundled/ffprobe",
    externalPrograms: true,
    onChange: (changed) => {
      batches.push(changed);
      events.push(...changed);
    },
    run: (program, args, { signal, stdout }) =>
      new Promise((resolve) => {
        const finish = (result: Partial<ProcessResult>) =>
          resolve({ code: 0, signal: null, output: "", ...result });
        calls.push({ program, args, signal, stdout, finish });
        signal.addEventListener("abort", () =>
          finish({ code: null, signal: "SIGKILL" }),
        );
      }),
    ...over,
  });
  return { jobs, calls, events, batches };
}

async function until(check: () => boolean, ms = 1_000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 1));
  }
}

function state(jobs: CommandJobs, id: string) {
  return jobs.list().find((j) => j.id === id);
}

describe("CommandJobs", () => {
  it("runs an each command once per file, one at a time", async () => {
    const { jobs, calls } = setup();
    const ids = jobs.enqueue("convert", [
      { workspaceId: "w", fileId: 1 },
      { workspaceId: "w", fileId: 2 },
    ]);
    expect(ids).toHaveLength(2);
    await until(() => calls.length === 1);
    expect(calls[0].program).toBe("/bundled/ffmpeg");
    expect(calls[0].args[1]).toBe(path.join(dir, "w-1.mp4"));
    expect(state(jobs, ids[1])?.state).toBe("queued");
    fs.writeFileSync(calls[0].args[2], "out");
    calls[0].finish({});
    await until(() => calls.length === 2);
    expect(state(jobs, ids[0])).toMatchObject({
      state: "done",
      outputName: "w-1.mov",
    });
    expect(fs.existsSync(path.join(dir, "w-1.mov"))).toBe(true);
    expect(jobs.outputPath(ids[0])).toBe(path.join(dir, "w-1.mov"));
    expect(jobs.outputPath(ids[1])).toBeNull();
  });

  it("runs an all command once with every file", async () => {
    const { jobs, calls } = setup();
    const ids = jobs.enqueue("all", [
      { workspaceId: "w", fileId: 1 },
      { workspaceId: "v", fileId: 3 },
    ]);
    expect(ids).toHaveLength(1);
    await until(() => calls.length === 1);
    expect(calls[0].args).toEqual([
      path.join(dir, "w-1.mp4"),
      path.join(dir, "v-3.mp4"),
    ]);
  });

  it("refuses a request as a whole", () => {
    const { jobs, events } = setup();
    expect(() =>
      jobs.enqueue("nope", [{ workspaceId: "w", fileId: 1 }]),
    ).toThrow(CommandRequestError);
    expect(() =>
      jobs.enqueue("convert", [
        { workspaceId: "w", fileId: 1 },
        { workspaceId: "w", fileId: 3 },
      ]),
    ).toThrow(/does not apply to image/);
    expect(() =>
      jobs.enqueue("convert", [{ workspaceId: "w", fileId: 9 }]),
    ).toThrow(/not found/);
    expect(events).toEqual([]);
  });

  it("fails a run, keeps its output and removes the partial file", async () => {
    const { jobs, calls } = setup();
    const [id] = jobs.enqueue("convert", [{ workspaceId: "w", fileId: 1 }]);
    await until(() => calls.length === 1);
    fs.writeFileSync(calls[0].args[2], "partial");
    calls[0].finish({ code: 1, output: "Invalid data" });
    await until(() => state(jobs, id)?.state === "failed");
    expect(state(jobs, id)).toMatchObject({
      error: "the program exited with code 1",
      output: "Invalid data",
    });
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("fails a run that wrote no output", async () => {
    const { jobs, calls } = setup();
    const [id] = jobs.enqueue("convert", [{ workspaceId: "w", fileId: 1 }]);
    await until(() => calls.length === 1);
    calls[0].finish({});
    await until(() => state(jobs, id)?.state === "failed");
    expect(state(jobs, id)?.error).toMatch(/did not write/);
  });

  it("fails one file that cannot be resolved and runs the others", async () => {
    const { jobs, calls } = setup({
      resolvePath: async (t) => {
        if (t.fileId === 1) throw new Error("path is outside scan root");
        return path.join(dir, "ok.mp4");
      },
    });
    const [bad, good] = jobs.enqueue("convert", [
      { workspaceId: "w", fileId: 1 },
      { workspaceId: "w", fileId: 2 },
    ]);
    await until(() => calls.length === 1);
    expect(state(jobs, bad)).toMatchObject({
      state: "failed",
      error: "path is outside scan root",
    });
    expect(state(jobs, good)?.state).toBe("running");
  });

  it("refuses programs outside the app when they are switched off", async () => {
    const { jobs, calls } = setup({ externalPrograms: false });
    const [external] = jobs.enqueue("all", [{ workspaceId: "w", fileId: 1 }]);
    await until(() => state(jobs, external)?.state === "failed");
    expect(calls).toEqual([]);
    jobs.enqueue("convert", [{ workspaceId: "w", fileId: 1 }]);
    await until(() => calls.length === 1);
  });

  it("cancels a queued job and a running one, removing the partial file", async () => {
    const { jobs, calls } = setup();
    const [first, second] = jobs.enqueue("convert", [
      { workspaceId: "w", fileId: 1 },
      { workspaceId: "w", fileId: 2 },
    ]);
    await until(() => calls.length === 1);
    jobs.cancel(second);
    expect(state(jobs, second)?.state).toBe("cancelled");
    fs.writeFileSync(calls[0].args[2], "partial");
    jobs.cancel(first);
    await until(() => state(jobs, first)?.state === "cancelled");
    expect(calls[0].signal.aborted).toBe(true);
    expect(calls).toHaveLength(1);
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("stops the jobs of a workspace being removed and waits for them", async () => {
    const { jobs, calls } = setup();
    const [onW] = jobs.enqueue("convert", [{ workspaceId: "w", fileId: 1 }]);
    const [onV] = jobs.enqueue("convert", [{ workspaceId: "v", fileId: 2 }]);
    await until(() => calls.length === 1);
    await jobs.cancelWorkspace("w");
    expect(state(jobs, onW)?.state).toBe("cancelled");
    await until(() => calls.length === 2);
    expect(state(jobs, onV)?.state).toBe("running");
  });

  it("does not wait for a job on another workspace", async () => {
    const { jobs, calls } = setup();
    const [onV] = jobs.enqueue("convert", [{ workspaceId: "v", fileId: 1 }]);
    const [onW] = jobs.enqueue("convert", [{ workspaceId: "w", fileId: 2 }]);
    await until(() => calls.length === 1);
    let removed = false;
    void jobs.cancelWorkspace("w").then(() => (removed = true));
    await until(() => removed);
    expect(state(jobs, onW)?.state).toBe("cancelled");
    expect(state(jobs, onV)?.state).toBe("running");
  });

  it("stops every job of the workspace, even when finished ones are forgotten meanwhile", async () => {
    const { jobs, calls } = setup();
    // As many finished jobs as are kept, so each cancel forgets one.
    for (let i = 0; i < KEPT_FINISHED_JOBS; i++) {
      jobs.cancel(
        jobs.enqueue("convert", [{ workspaceId: "v", fileId: 1 }])[0],
      );
    }
    const [running] = jobs.enqueue("convert", [
      { workspaceId: "w", fileId: 1 },
    ]);
    await until(() => calls.length === 1);
    const queued = jobs.enqueue("convert", [
      { workspaceId: "w", fileId: 1 },
      { workspaceId: "w", fileId: 2 },
      { workspaceId: "w", fileId: 1 },
    ]);
    await jobs.cancelWorkspace("w");
    expect([running, ...queued].map((id) => state(jobs, id)?.state)).toEqual([
      "cancelled",
      "cancelled",
      "cancelled",
      "cancelled",
    ]);
    expect(calls).toHaveLength(1);
  });

  it("refuses new jobs on a workspace being removed, until it is released", async () => {
    const { jobs, calls } = setup();
    await jobs.cancelWorkspace("w");
    expect(() =>
      jobs.enqueue("convert", [{ workspaceId: "w", fileId: 1 }]),
    ).toThrow(CommandRequestError);
    await expect(
      jobs.preview("convert", [{ workspaceId: "w", fileId: 1 }]),
    ).rejects.toBeInstanceOf(CommandRequestError);
    // Another workspace goes on as before.
    jobs.enqueue("convert", [{ workspaceId: "v", fileId: 1 }]);
    await until(() => calls.length === 1);
    // The same folder may be added again once the removal is over.
    jobs.releaseWorkspace("w");
    expect(
      jobs.enqueue("convert", [{ workspaceId: "w", fileId: 1 }]),
    ).toHaveLength(1);
  });

  it("tells the changes of one turn together, however many files (#758)", async () => {
    const { jobs, calls, batches } = setup();
    const ids = jobs.enqueue(
      "convert",
      [1, 2, 1, 2, 1].map((fileId) => ({ workspaceId: "w", fileId })),
    );
    await until(() => calls.length === 1);
    expect(batches).toHaveLength(1);
    expect(batches[0].map((j) => j.id)).toEqual(ids);
    await jobs.cancelWorkspace("w");
    await until(() =>
      ids.every((id) => state(jobs, id)?.state === "cancelled"),
    );
    // The four still queued at once; the running one once its program has
    // stopped.
    expect(batches.slice(1).map((b) => b.length)).toEqual([4, 1]);
  });

  it("removes the running job's temporary file at once when quitting cannot wait (#758)", async () => {
    const { jobs, calls } = setup({
      // A program that does not stop when asked, as one may not in the
      // moment before the app exits.
      run: (_program, args) =>
        new Promise(() => {
          calls.push({
            program: "",
            args,
            signal: new AbortController().signal,
            finish: () => {},
          });
        }),
    });
    jobs.enqueue("convert", [{ workspaceId: "w", fileId: 1 }]);
    await until(() => calls.length === 1);
    const tmp = calls[0].args[2];
    fs.writeFileSync(tmp, "half");
    void jobs.abortAll();
    jobs.discardRunningOutput();
    expect(fs.existsSync(tmp)).toBe(false);
  });

  it("clears what an earlier run left in the output folder before writing (#758)", async () => {
    const { jobs, calls } = setup();
    const left = path.join(dir, ".meguri-part-0123456789ab.mov");
    fs.writeFileSync(left, "half");
    jobs.enqueue("convert", [{ workspaceId: "w", fileId: 1 }]);
    await until(() => calls.length === 1);
    expect(fs.existsSync(left)).toBe(false);
  });

  it("stops everything on quit and starts nothing after", async () => {
    const { jobs, calls } = setup();
    const ids = jobs.enqueue("convert", [
      { workspaceId: "w", fileId: 1 },
      { workspaceId: "w", fileId: 2 },
    ]);
    await until(() => calls.length === 1);
    await jobs.abortAll();
    expect(ids.map((id) => state(jobs, id)?.state)).toEqual([
      "cancelled",
      "cancelled",
    ]);
    expect(calls).toHaveLength(1);
    expect(() =>
      jobs.enqueue("convert", [{ workspaceId: "w", fileId: 1 }]),
    ).toThrow();
  });

  it("tells each change and keeps a limited number of finished jobs", async () => {
    const { jobs, calls, events } = setup();
    const [id] = jobs.enqueue("convert", [{ workspaceId: "w", fileId: 1 }]);
    await until(() => calls.length === 1);
    // Queued and started in the same turn: told once, as it is after both.
    expect(events.map((e) => e.state)).toEqual(["running"]);
    expect(events[0].id).toBe(id);
    calls[0].finish({ code: 2 });
    await until(() => events.length === 2);
    expect(events[1].state).toBe("failed");
    for (let i = 0; i < KEPT_FINISHED_JOBS + 5; i++) {
      jobs.cancel(
        jobs.enqueue("convert", [{ workspaceId: "w", fileId: 2 }])[0],
      );
    }
    await until(() =>
      jobs.list().every((j) => j.state !== "running" && j.state !== "queued"),
    );
    expect(jobs.list()).toHaveLength(KEPT_FINISHED_JOBS);
    expect(jobs.list().some((j) => j.id === id)).toBe(false);
  });
});

describe("CommandJobs output folder and preview (#745)", () => {
  const INTO = (outputDir: string): Command => ({
    ...CONVERT,
    id: "into",
    outputDir,
  });

  it("writes into a relative outputDir, creating it", async () => {
    const { jobs, calls } = setup({ command: () => INTO("converted") });
    const [id] = jobs.enqueue("into", [{ workspaceId: "w", fileId: 1 }]);
    await until(() => calls.length === 1);
    const tmp = calls[0].args[2];
    expect(path.dirname(tmp)).toBe(path.join(dir, "converted"));
    fs.writeFileSync(tmp, "out");
    calls[0].finish({});
    await until(() => state(jobs, id)?.state === "done");
    expect(jobs.outputPath(id)).toBe(path.join(dir, "converted", "w-1.mov"));
  });

  it("fails a run whose absolute outputDir is missing, without creating it", async () => {
    const missing = path.join(dir, "not-mounted", "Converted");
    const { jobs, calls } = setup({ command: () => INTO(missing) });
    const [id] = jobs.enqueue("into", [{ workspaceId: "w", fileId: 1 }]);
    await until(() => state(jobs, id)?.state === "failed");
    expect(calls).toHaveLength(0);
    expect(state(jobs, id)?.error).toContain("output folder does not exist");
    expect(fs.existsSync(path.join(dir, "not-mounted"))).toBe(false);
  });

  it("previews each folder, its state and the names planned in it", async () => {
    const abs = path.join(dir, "abs");
    fs.mkdirSync(abs);
    fs.writeFileSync(path.join(abs, "w-1.mov"), "");
    const { jobs, calls } = setup({ command: () => INTO(abs) });
    const preview = await jobs.preview("into", [
      { workspaceId: "w", fileId: 1 },
      { workspaceId: "w", fileId: 2 },
    ]);
    expect(preview).toEqual({
      commandId: "into",
      commandName: "Convert",
      files: 2,
      outputs: [
        { folder: abs, state: "exists", names: ["w-1 (1).mov", "w-2.mov"] },
      ],
      program: null,
    });
    expect(calls).toHaveLength(0);
  });

  it("previews a relative folder to create and an absolute one missing", async () => {
    const relative = await setup({ command: () => INTO("out") }).jobs.preview(
      "into",
      [{ workspaceId: "w", fileId: 1 }],
    );
    expect(relative.outputs).toEqual([
      { folder: path.join(dir, "out"), state: "create", names: ["w-1.mov"] },
    ]);
    expect(fs.existsSync(path.join(dir, "out"))).toBe(false);
    const missing = path.join(dir, "gone");
    const absolute = await setup({ command: () => INTO(missing) }).jobs.preview(
      "into",
      [{ workspaceId: "w", fileId: 1 }],
    );
    expect(absolute.outputs?.[0].state).toBe("missing");
  });

  it("previews the program of a command that writes no output", async () => {
    const { jobs } = setup();
    const preview = await jobs.preview("all", [
      { workspaceId: "w", fileId: 1 },
      { workspaceId: "w", fileId: 3 },
    ]);
    expect(preview).toMatchObject({
      files: 2,
      outputs: null,
      program: "/opt/tool",
    });
  });

  it("refuses a preview as it would refuse the run", async () => {
    const { jobs } = setup();
    await expect(
      jobs.preview("convert", [{ workspaceId: "w", fileId: 3 }]),
    ).rejects.toBeInstanceOf(CommandRequestError);
  });
});

describe("CommandJobs progress (#746)", () => {
  const timed = (duration: number | null) =>
    ({
      describe: (t: CommandTarget) => ({
        kind: t.fileId === 3 ? ("image" as const) : ("video" as const),
        name: `${t.workspaceId}-${t.fileId}.mp4`,
        duration,
      }),
    }) satisfies Partial<CommandJobsDeps>;

  it("reports how far an ffmpeg run on a file of known duration has got", async () => {
    const { jobs, calls, events } = setup(timed(10));
    const [id] = jobs.enqueue("convert", [{ workspaceId: "w", fileId: 1 }]);
    await until(() => calls.length === 1);
    expect(calls[0].args.slice(0, 3)).toEqual([
      "-progress",
      "pipe:1",
      "-nostats",
    ]);
    expect(state(jobs, id)?.progress).toBe(0);
    calls[0].stdout!(Buffer.from("out_time_us=2500000\n"));
    expect(state(jobs, id)?.progress).toBe(0.25);
    // Reports closer together than the interval are not passed on.
    calls[0].stdout!(Buffer.from("out_time_us=5000000\n"));
    expect(state(jobs, id)?.progress).toBe(0.25);
    fs.writeFileSync(calls[0].args.at(-1)!, "out");
    calls[0].finish({});
    await until(() => state(jobs, id)?.state === "done");
    expect(state(jobs, id)?.progress).toBeNull();
    expect(events.at(-1)?.progress).toBeNull();
  });

  it("reports none for a file of unknown duration", async () => {
    const { jobs, calls } = setup(timed(null));
    const [id] = jobs.enqueue("convert", [{ workspaceId: "w", fileId: 1 }]);
    await until(() => calls.length === 1);
    expect(calls[0].args[0]).toBe("-i");
    expect(calls[0].stdout).toBeUndefined();
    expect(state(jobs, id)?.progress).toBeNull();
  });

  it("reports none for an all command or another program", async () => {
    const { jobs, calls } = setup(timed(10));
    const [id] = jobs.enqueue("all", [
      { workspaceId: "w", fileId: 1 },
      { workspaceId: "w", fileId: 2 },
    ]);
    await until(() => calls.length === 1);
    expect(calls[0].args).not.toContain("-progress");
    expect(state(jobs, id)?.progress).toBeNull();
  });
});

describe("CommandJobs with the bundled ffmpeg", () => {
  it("converts a file to a new one next to it", async () => {
    const { FFMPEG } = await import("../ffmpeg-paths.js");
    const { execFileSync } = await import("node:child_process");
    const input = path.join(dir, "tone.wav");
    execFileSync(FFMPEG, [
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=duration=0.2",
      input,
    ]);
    const toPcm: Command = {
      id: "pcm",
      name: "PCM in MOV",
      program: "{ffmpeg}",
      args: [
        "-hide_banner",
        "-i",
        "{path}",
        "-c:a",
        "pcm_s16le",
        "{output:.mov}",
      ],
      run: "each",
      kinds: ["audio"],
    };
    const events: CommandJob[] = [];
    const jobs = new CommandJobs({
      command: () => toPcm,
      describe: () => ({ kind: "audio", name: "tone.wav" }),
      resolvePath: async () => input,
      bundledPath: () => FFMPEG,
      externalPrograms: false,
      onChange: (changed) => events.push(...changed),
    });
    const [id] = jobs.enqueue("pcm", [{ workspaceId: "w", fileId: 1 }]);
    await until(
      () =>
        events.some(
          (e) => e.id === id && e.state !== "queued" && e.state !== "running",
        ),
      10_000,
    );
    expect(state(jobs, id)).toMatchObject({
      state: "done",
      outputName: "tone.mov",
    });
    expect(fs.readdirSync(dir).sort()).toEqual(["tone.mov", "tone.wav"]);
  });
});

describe("the built-in commands with the bundled ffmpeg", () => {
  it("each converts a phone clip into a MOV with PCM audio", async () => {
    const { FFMPEG, FFPROBE } = await import("../ffmpeg-paths.js");
    const { BUILTIN_COMMANDS } = await import("../commands/builtins.js");
    const { execFileSync } = await import("node:child_process");
    const input = path.join(dir, "clip.mp4");
    execFileSync(FFMPEG, [
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=320x180:rate=24:duration=0.5",
      "-f",
      "lavfi",
      "-i",
      "sine=duration=0.5",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      input,
    ]);
    const events: CommandJob[] = [];
    const jobs = new CommandJobs({
      command: (id) => BUILTIN_COMMANDS.find((c) => c.id === id),
      // A known duration, so the runs report progress (#746) as they would
      // in the app.
      describe: () => ({ kind: "video", name: "clip.mp4", duration: 0.5 }),
      resolvePath: async () => input,
      bundledPath: (p) => (p === "{ffmpeg}" ? FFMPEG : FFPROBE),
      externalPrograms: false,
      onChange: (changed) => events.push(...changed),
    });
    const ids = BUILTIN_COMMANDS.map(
      (c) => jobs.enqueue(c.id, [{ workspaceId: "w", fileId: 1 }])[0],
    );
    await until(
      () =>
        ids.every((id) => ["done", "failed"].includes(state(jobs, id)!.state)),
      30_000,
    );
    for (const id of ids) {
      expect(state(jobs, id)).toMatchObject({ state: "done", error: null });
      expect(events.some((e) => e.id === id && (e.progress ?? 0) > 0)).toBe(
        true,
      );
      const out = jobs.outputPath(id)!;
      const audio = execFileSync(FFPROBE, [
        "-v",
        "error",
        "-select_streams",
        "a:0",
        "-show_entries",
        "stream=codec_name",
        "-of",
        "csv=p=0",
        out,
      ])
        .toString()
        .trim();
      expect(audio).toBe("pcm_s16le");
    }
  }, 60_000);
});

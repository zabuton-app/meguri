// The example commands in the user guide (guide/commands.md, "Examples"):
// each is a valid command, and each one running the bundled ffmpeg writes its
// file, so an example that stops working fails here rather than for the user
// who pasted it. test.yml runs the core suite when guide/commands.md changes,
// though it skips it for other guide pages.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  CommandSchema,
  type Command,
  type CommandJob,
} from "../../../shared/commands.js";
import { FFMPEG, FFPROBE } from "../ffmpeg-paths.js";
import { CommandJobs } from "../commands/jobs.js";
import { parseUserCommands } from "../commands/userCommands.js";

// The English page: the other languages show the same examples unchanged.
const GUIDE = fileURLToPath(
  new URL("../../../guide/commands.md", import.meta.url),
);

/** The examples in a page of the guide: a json block after the marker. */
function examplesIn(markdown: string): unknown[] {
  return [
    ...markdown.matchAll(
      /<!-- command-example -->\s*```json\r?\n([\s\S]*?)\r?\n```/g,
    ),
  ].map((m) => JSON.parse(m[1]) as unknown);
}

/** The examples as the guide shows them. */
function examples(): unknown[] {
  return examplesIn(fs.readFileSync(GUIDE, "utf8"));
}

describe("the guide's example commands", () => {
  it("are there", () => {
    expect(examples().length).toBeGreaterThan(5);
  });

  // A Windows checkout can have the page with CRLF line endings.
  it("are found with CRLF line endings too", () => {
    const markdown = fs.readFileSync(GUIDE, "utf8").replace(/\r?\n/g, "\r\n");
    expect(examplesIn(markdown)).toEqual(examples());
  });

  it("are each a valid command, with an id of their own", () => {
    const all = examples();
    for (const example of all) {
      expect(CommandSchema.safeParse(example).error?.issues ?? []).toEqual([]);
    }
    // Pasted into one file together, all of them load.
    const { commands, problems } = parseUserCommands(
      JSON.stringify({ commands: all }),
      { externalPrograms: true },
    );
    expect(problems).toEqual([]);
    expect(commands).toHaveLength(all.length);
  });
});

describe("the guide's example commands with the bundled ffmpeg", () => {
  let dir = "";
  let clip = "";
  let photo = "";

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-command-examples-"));
    clip = path.join(dir, "clip.mp4");
    photo = path.join(dir, "photo.jpg");
    // A portrait clip with sound, and a photo wider than 1920 px.
    execFileSync(FFMPEG, [
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=360x640:rate=24:duration=0.5",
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
      clip,
    ]);
    execFileSync(FFMPEG, [
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=2400x1600",
      "-frames:v",
      "1",
      photo,
    ]);
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function probe(file: string, entries: string): string {
    return execFileSync(FFPROBE, [
      "-v",
      "error",
      "-show_entries",
      entries,
      "-of",
      "csv=p=0",
      file,
    ])
      .toString()
      .trim();
  }

  it("each write their file", async () => {
    const bundled = (examples() as Command[]).filter(
      (c) => c.program === "{ffmpeg}",
    );
    expect(bundled.length).toBeGreaterThan(0);
    const outputDir = path.join(dir, "absolute");
    fs.mkdirSync(outputDir);
    // An absolute folder in the guide stands for one of the user's; here, one
    // that exists.
    const commands = bundled.map((c) =>
      c.outputDir && path.isAbsolute(c.outputDir) ? { ...c, outputDir } : c,
    );
    const events: CommandJob[] = [];
    const jobs = new CommandJobs({
      command: (id) => commands.find((c) => c.id === id),
      describe: ({ fileId }) =>
        fileId === 1
          ? { kind: "video", name: "clip.mp4", duration: 0.5 }
          : { kind: "image", name: "photo.jpg" },
      resolvePath: async ({ fileId }) => (fileId === 1 ? clip : photo),
      bundledPath: (p) => (p === "{ffmpeg}" ? FFMPEG : FFPROBE),
      externalPrograms: false,
      onChange: (changed) => events.push(...changed),
    });
    const ids = commands.map(
      (c) =>
        jobs.enqueue(c.id, [
          { workspaceId: "w", fileId: c.kinds.includes("video") ? 1 : 2 },
        ])[0],
    );
    const deadline = Date.now() + 60_000;
    while (
      !ids.every((id) =>
        ["done", "failed", "cancelled"].includes(
          jobs.list().find((j) => j.id === id)!.state,
        ),
      )
    ) {
      if (Date.now() > deadline) throw new Error("timed out");
      await new Promise((r) => setTimeout(r, 10));
    }
    const outputs = new Map<string, string>();
    for (const [i, id] of ids.entries()) {
      const job = jobs.list().find((j) => j.id === id)!;
      expect({
        id: commands[i].id,
        state: job.state,
        output: job.output,
      }).toEqual({ id: commands[i].id, state: "done", output: null });
      const out = jobs.outputPath(id)!;
      expect(fs.statSync(out).size).toBeGreaterThan(0);
      outputs.set(commands[i].id, out);
    }
    // What a few of them say they do.
    expect(probe(outputs.get("rotate-cw")!, "stream=width,height")).toMatch(
      /^640,360/,
    );
    expect(probe(outputs.get("photo-1920")!, "stream=width,height")).toBe(
      "1920,1280",
    );
    expect(probe(outputs.get("audio-wav")!, "stream=codec_name")).toBe(
      "pcm_s16le",
    );
  }, 90_000);
});

import { describe, expect, it } from "vitest";
import { sampleFileRow } from "@/test/fixtures";
import type { FileRow } from "@/ipc/types";
import {
  applicableCommands,
  commandName,
  isJobOver,
  mergeJobs,
} from "@/lib/commands";
import {
  KEPT_FINISHED_JOBS,
  type CommandInfo,
  type CommandJob,
} from "@shared/commands";

const row = (kind: string): FileRow => ({ ...sampleFileRow, kind });
const VIDEO_ONLY: CommandInfo = {
  id: "v",
  name: "V",
  kinds: ["video"],
  builtIn: false,
};
const ANY: CommandInfo = {
  id: "a",
  name: "A",
  kinds: ["video", "image", "audio"],
  builtIn: false,
};

function job(id: string, state: CommandJob["state"]): CommandJob {
  return {
    id,
    commandId: "c",
    commandName: "C",
    files: [],
    state,
    error: null,
    output: null,
    outputName: null,
    progress: null,
  };
}

describe("applicableCommands", () => {
  it("keeps the commands every file is a kind of", () => {
    expect(applicableCommands([VIDEO_ONLY, ANY], [row("video")])).toEqual([
      VIDEO_ONLY,
      ANY,
    ]);
    expect(
      applicableCommands([VIDEO_ONLY, ANY], [row("video"), row("image")]),
    ).toEqual([ANY]);
  });

  it("offers nothing for no files", () => {
    expect(applicableCommands([ANY], [])).toEqual([]);
  });
});

describe("commandName", () => {
  const t = (key: string) => `t:${key}`;
  it("translates a built-in command and keeps a user's own name", () => {
    expect(commandName(t, { id: "builtin.pcm-mov", name: "x" })).toBe(
      "t:runCommand.builtin.pcmMov",
    );
    expect(commandName(t, { id: "mine", name: "Mine" })).toBe("Mine");
  });
});

describe("mergeJobs", () => {
  it("replaces jobs by id and adds new ones at the end, in their order", () => {
    const jobs = [job("a", "queued"), job("b", "queued")];
    expect(mergeJobs(jobs, [job("a", "running")]).map((j) => j.state)).toEqual([
      "running",
      "queued",
    ]);
    expect(
      mergeJobs(jobs, [
        job("c", "queued"),
        job("b", "done"),
        job("d", "queued"),
      ]).map((j) => `${j.id}:${j.state}`),
    ).toEqual(["a:queued", "b:done", "c:queued", "d:queued"]);
  });

  it("forgets the oldest finished jobs past the number main keeps", () => {
    let jobs: CommandJob[] = [job("q", "queued")];
    for (let i = 0; i < KEPT_FINISHED_JOBS + 2; i++)
      jobs = mergeJobs(jobs, [job(`d${i}`, "done")]);
    expect(jobs.filter(isJobOver)).toHaveLength(KEPT_FINISHED_JOBS);
    expect(jobs[0].id).toBe("q");
    expect(jobs.some((j) => j.id === "d0" || j.id === "d1")).toBe(false);
  });

  it("caps a batch past the number main keeps too", () => {
    const many = Array.from({ length: KEPT_FINISHED_JOBS + 3 }, (_, i) =>
      job(`d${i}`, "done"),
    );
    const jobs = mergeJobs([job("q", "queued")], many);
    expect(jobs.filter(isJobOver)).toHaveLength(KEPT_FINISHED_JOBS);
    expect(jobs.at(-1)?.id).toBe(`d${KEPT_FINISHED_JOBS + 2}`);
  });
});

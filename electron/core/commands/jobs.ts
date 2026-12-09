// The queue command runs go through. One run at a time across every
// workspace: commands compete with thumbnail generation for the CPU, and one
// at a time is also what keeps two runs from picking the same output name.
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  KEPT_FINISHED_JOBS,
  isBundledProgram,
  outputExt,
  type Command,
  type CommandJob,
  type CommandPreview,
} from "../../../shared/commands.js";
import type { Kind } from "../types.js";
import { scopedLog } from "../logger.js";
import { expandArgs } from "./args.js";
import {
  MissingOutputError,
  outputFolder,
  outputFolderState,
  pendingOutput,
  planOutputNames,
  prepareOutputFolder,
  removeLeftovers,
} from "./output.js";
import { runProcess, type ProcessResult } from "./process.js";
import { FfmpegProgress, progressShare, withProgressArgs } from "./progress.js";

const log = scopedLog("commands");

/** Progress reaches the renderer at most this often: ffmpeg reports twice a
 *  second or more, and each report is an IPC event and a render. */
const PROGRESS_INTERVAL_MS = 500;

export interface CommandTarget {
  workspaceId: string;
  fileId: number;
}

export interface CommandJobsDeps {
  /** The command with this id, or undefined. */
  command: (id: string) => Command | undefined;
  /** The file's kind, name and duration (seconds, when known) from its
   *  workspace, or null when the workspace or the file is unknown. */
  describe: (
    target: CommandTarget,
  ) => { kind: Kind; name: string; duration?: number | null } | null;
  /** The file's absolute path, checked to be inside its workspace's root;
   *  throws when it cannot be. Asked just before the run, since the file may
   *  have gone (or its drive been unmounted) while the job waited. */
  resolvePath: (target: CommandTarget) => Promise<string>;
  /** The path of a bundled program ("{ffmpeg}"). */
  bundledPath: (program: "{ffmpeg}" | "{ffprobe}") => string;
  /** Whether commands may start programs outside the app; when false, only
   *  commands running a bundled program run. */
  externalPrograms: boolean;
  /** Told the jobs that changed, as they are now: once per turn of the event
   *  loop at most, so queuing or cancelling thousands of jobs is one event,
   *  not thousands for the renderer to merge and draw one by one. */
  onChange: (jobs: CommandJob[]) => void;
  /** Starts the program; runProcess, replaced in tests. */
  run?: typeof runProcess;
}

export class CommandRequestError extends Error {}

interface Entry {
  job: CommandJob;
  command: Command;
  controller: AbortController;
  /** Where the new file went, once a run that writes one is done. */
  outputPath: string | null;
  /** The duration of each file, for progress; null when unknown. */
  durations: (number | null)[];
}

export class CommandJobs {
  /** Every job kept, oldest first. */
  private readonly entries: Entry[] = [];
  /** The run under way, to wait for when it is stopped. */
  private current: { entry: Entry; done: Promise<void> } | null = null;
  /** The temporary file the run under way writes, if any. */
  private currentTmp: string | null = null;
  /** Quitting: nothing starts any more. */
  private stopped = false;
  /** Workspaces being removed: no job on them is queued or started, from
   *  cancelWorkspace until releaseWorkspace. */
  private readonly closing = new Set<string>();

  constructor(private readonly deps: CommandJobsDeps) {}

  /**
   * Queues `commandId` on `targets`: one job per file for an `each` command,
   * one for all of them for an `all` one. Refused as a whole when the command
   * is unknown, a file is unknown, or a file is of a kind the command does not
   * apply to, so a request never runs on only part of what was asked.
   */
  enqueue(commandId: string, targets: CommandTarget[]): string[] {
    if (this.stopped) throw new CommandRequestError("the app is quitting");
    const { command, files, durations } = this.request(commandId, targets);
    const groups =
      command.run === "each"
        ? files.map((file, i) => ({ files: [file], durations: [durations[i]] }))
        : [{ files, durations }];
    const ids = groups.map((group) => {
      const entry: Entry = {
        command,
        controller: new AbortController(),
        outputPath: null,
        durations: group.durations,
        job: {
          id: randomUUID(),
          commandId: command.id,
          commandName: command.name,
          files: group.files,
          state: "queued",
          error: null,
          output: null,
          outputName: null,
          progress: null,
        },
      };
      this.entries.push(entry);
      this.changed(entry);
      return entry.job.id;
    });
    this.pump();
    return ids;
  }

  /**
   * What running `commandId` on `targets` would write, for the user to
   * confirm first: each output folder, whether it is there, and the names
   * planned in it. Worked out with the functions the run uses. Refused as
   * enqueue would refuse it.
   */
  async preview(
    commandId: string,
    targets: CommandTarget[],
  ): Promise<Omit<CommandPreview, "revision">> {
    const { command, files } = this.request(commandId, targets);
    const base = {
      commandId: command.id,
      commandName: command.name,
      files: files.length,
    };
    const ext = outputExt(command);
    // Nothing Meguri writes: say what program runs instead.
    if (!ext) return { ...base, outputs: null, program: command.program };
    const paths = await Promise.all(
      targets.map((target) => this.deps.resolvePath(target)),
    );
    const dirs = paths.map((file) => outputFolder(file, command.outputDir));
    const names = await planOutputNames(paths, dirs, ext);
    const outputs: NonNullable<CommandPreview["outputs"]> = [];
    for (const [i, dir] of dirs.entries()) {
      let group = outputs.find((o) => o.folder === dir);
      if (!group) {
        group = {
          folder: dir,
          state: await outputFolderState(dir, command.outputDir),
          names: [],
        };
        outputs.push(group);
      }
      group.names.push(names[i]);
    }
    return { ...base, outputs, program: null };
  }

  /** The command and the named files of a request, or why it is refused:
   *  the command or a file is unknown, or a file is of a kind the command
   *  does not apply to. */
  private request(
    commandId: string,
    targets: CommandTarget[],
  ): {
    command: Command;
    files: CommandJob["files"];
    durations: (number | null)[];
  } {
    const command = this.deps.command(commandId);
    if (!command) throw new CommandRequestError("unknown command");
    if (targets.length === 0) throw new CommandRequestError("no files");
    if (targets.some((target) => this.closing.has(target.workspaceId)))
      throw new CommandRequestError("the workspace is being removed");
    const durations: (number | null)[] = [];
    const files = targets.map((target) => {
      const file = this.deps.describe(target);
      if (!file) throw new CommandRequestError("file not found");
      if (!command.kinds.includes(file.kind))
        throw new CommandRequestError(
          `"${command.name}" does not apply to ${file.kind} files`,
        );
      durations.push(file.duration ?? null);
      return { ...target, name: file.name };
    });
    return { command, files, durations };
  }

  /** Every job kept, oldest first. */
  list(): CommandJob[] {
    return this.entries.map((entry) => snapshot(entry.job));
  }

  /** The file a finished job wrote, or null when it wrote none (or the job
   *  is no longer kept). */
  outputPath(jobId: string): string | null {
    return this.entries.find((e) => e.job.id === jobId)?.outputPath ?? null;
  }

  /** Cancels a job that is queued or running; one already over stays as it
   *  ended. */
  cancel(jobId: string): void {
    const entry = this.entries.find((e) => e.job.id === jobId);
    if (entry) this.cancelEntry(entry);
  }

  /**
   * Cancels every job on a file of workspace `id`, and waits for the one
   * running to have stopped: the workspace is being removed. Until
   * releaseWorkspace, no job on it is queued or started, since its files stay
   * reachable while the rest of the removal runs.
   */
  async cancelWorkspace(id: string): Promise<void> {
    this.closing.add(id);
    // A copy: a cancel may forget an old job, which takes it out of entries.
    for (const entry of [...this.entries]) {
      if (onWorkspace(entry, id)) this.cancelEntry(entry);
    }
    // A run on another workspace goes on: the removal need not wait for it.
    if (this.current && onWorkspace(this.current.entry, id))
      await this.current.done;
  }

  /** The removal of workspace `id` is over: a workspace added again with
   *  the same id takes jobs again. */
  releaseWorkspace(id: string): void {
    this.closing.delete(id);
  }

  /**
   * Removes the running job's temporary file now, for a quit that cannot
   * wait for the run to clean up after itself (macOS, an OS log-off): the
   * process would end first and leave it. On Windows the program may still
   * hold it for a moment; the next run into that folder removes it then.
   */
  discardRunningOutput(): void {
    if (!this.currentTmp) return;
    try {
      fs.rmSync(this.currentTmp, { force: true });
    } catch (e) {
      log.warn("[commands] could not remove the temporary file on quit", e);
    }
  }

  /** On quit: cancels every job, and waits for the one running to have
   *  stopped. */
  async abortAll(): Promise<void> {
    this.stopped = true;
    for (const entry of [...this.entries]) this.cancelEntry(entry);
    await this.current?.done;
  }

  private cancelEntry(entry: Entry): void {
    if (entry.job.state === "queued") {
      this.update(entry, { state: "cancelled" });
    } else if (entry.job.state === "running") {
      // The run notices, stops the program and cleans up.
      entry.controller.abort();
    }
  }

  private update(entry: Entry, change: Partial<CommandJob>): void {
    Object.assign(entry.job, change);
    if (entry.job.state !== "running") entry.job.progress = null;
    if (isOver(entry.job.state)) this.forgetOldJobs();
    this.changed(entry);
  }

  /** Jobs changed in this turn, told together at its end. */
  private readonly unsent = new Map<string, Entry>();

  private changed(entry: Entry): void {
    if (this.unsent.size === 0) queueMicrotask(() => this.send());
    this.unsent.set(entry.job.id, entry);
  }

  private send(): void {
    const jobs = [...this.unsent.values()].map((entry) => snapshot(entry.job));
    this.unsent.clear();
    if (jobs.length > 0) this.deps.onChange(jobs);
  }

  private forgetOldJobs(): void {
    let over = this.entries.filter((e) => isOver(e.job.state)).length;
    for (let i = 0; i < this.entries.length && over > KEPT_FINISHED_JOBS;) {
      if (isOver(this.entries[i].job.state)) {
        this.entries.splice(i, 1);
        over -= 1;
      } else {
        i += 1;
      }
    }
  }

  private pump(): void {
    if (this.current || this.stopped) return;
    let next: Entry | undefined;
    while ((next = this.entries.find((e) => e.job.state === "queued"))) {
      // Cancelled already by cancelWorkspace; this only keeps one that
      // slipped through from starting on a workspace being removed.
      if (![...this.closing].some((id) => onWorkspace(next!, id))) break;
      this.update(next, { state: "cancelled" });
    }
    if (!next) return;
    this.current = {
      entry: next,
      done: this.runEntry(next).finally(() => {
        this.current = null;
        this.currentTmp = null;
        this.pump();
      }),
    };
  }

  private async runEntry(entry: Entry): Promise<void> {
    const { command, controller } = entry;
    this.update(entry, { state: "running" });
    const ext = outputExt(command);
    let output: ReturnType<typeof pendingOutput> | null = null;
    try {
      const program = this.programPath(command.program);
      const files = await Promise.all(
        entry.job.files.map((file) => this.deps.resolvePath(file)),
      );
      if (controller.signal.aborted) {
        this.update(entry, { state: "cancelled" });
        return;
      }
      if (ext) {
        const dir = await prepareOutputFolder(
          outputFolder(files[0], command.outputDir),
          command.outputDir,
        );
        await removeLeftovers(dir);
        output = pendingOutput(files[0], ext, dir);
        this.currentTmp = output.tmp;
      }
      let args = expandArgs(command, { files, output: output?.tmp ?? null });
      const progress = this.progressOf(entry, args);
      if (progress) {
        args = progress.args;
        this.update(entry, { progress: 0 });
      }
      const run = this.deps.run ?? runProcess;
      const result = await run(program, args, {
        cwd: path.dirname(files[0]),
        signal: controller.signal,
        stdout: progress?.stdout,
      });
      if (controller.signal.aborted) {
        await output?.discard();
        this.update(entry, { state: "cancelled" });
        return;
      }
      if (result.code !== 0) {
        await output?.discard();
        this.update(entry, {
          state: "failed",
          error: exitDescription(result),
          output: result.output,
        });
        return;
      }
      const written = output ? await output.finalize() : null;
      entry.outputPath = written;
      this.update(entry, {
        state: "done",
        outputName: written ? path.basename(written) : null,
      });
    } catch (e) {
      await output?.discard().catch(() => {});
      const error =
        e instanceof MissingOutputError ? e.message : startDescription(e);
      log.warn(`"${command.name}" failed:`, e);
      this.update(entry, { state: "failed", error });
    }
  }

  /**
   * For a run whose progress can be told, the arguments that make ffmpeg
   * report it and the reader of its reports: the bundled ffmpeg on one file
   * of a known duration, whose command does not ask for progress itself. An
   * `all` run has several inputs, and one share for them would mean nothing.
   */
  private progressOf(
    entry: Entry,
    args: string[],
  ): { args: string[]; stdout: (chunk: Buffer) => void } | null {
    const duration = entry.durations[0];
    if (
      entry.command.program !== "{ffmpeg}" ||
      entry.command.run !== "each" ||
      !duration ||
      duration <= 0
    )
      return null;
    const withProgress = withProgressArgs(args);
    if (!withProgress) return null;
    let last = -Infinity;
    const reader = new FfmpegProgress((seconds) => {
      const now = Date.now();
      if (now - last < PROGRESS_INTERVAL_MS) return;
      last = now;
      if (entry.job.state === "running")
        this.update(entry, { progress: progressShare(seconds, duration) });
    });
    return { args: withProgress, stdout: (chunk) => reader.push(chunk) };
  }

  private programPath(program: string): string {
    if (isBundledProgram(program)) return this.deps.bundledPath(program);
    if (!this.deps.externalPrograms)
      throw new Error("this build cannot start programs outside the app");
    return program;
  }
}

function onWorkspace(entry: Entry, id: string): boolean {
  return entry.job.files.some((file) => file.workspaceId === id);
}

function isOver(state: CommandJob["state"]): boolean {
  return state === "done" || state === "failed" || state === "cancelled";
}

function snapshot(job: CommandJob): CommandJob {
  return { ...job, files: job.files.map((file) => ({ ...file })) };
}

function exitDescription(result: ProcessResult): string {
  return result.code === null
    ? `the program was ended by ${result.signal}`
    : `the program exited with code ${result.code}`;
}

function startDescription(e: unknown): string {
  const code = (e as NodeJS.ErrnoException | null)?.code;
  if (code === "ENOENT") return "the program or a file was not found";
  if (code === "EACCES") return "permission denied";
  return e instanceof Error ? e.message : String(e);
}

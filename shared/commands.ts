// Commands: a program run on selected files (#713). A command is data, not
// code: a program, an argument list with placeholders, and how it takes the
// files. The main process runs them (electron/core/commands/); the renderer
// only names a command and the files.
import { z } from "zod";
import { KindSchema } from "./ipc/schema.js";

/** The bundled programs, resolved through electron/core/ffmpeg-paths.ts. */
export const BUNDLED_PROGRAMS = ["{ffmpeg}", "{ffprobe}"] as const;
export type BundledProgram = (typeof BUNDLED_PROGRAMS)[number];

export function isBundledProgram(program: string): program is BundledProgram {
  return (BUNDLED_PROGRAMS as readonly string[]).includes(program);
}

/** Placeholders that stand for a part of the one file of an `each` command. */
const FILE_PLACEHOLDERS = ["path", "dir", "name", "stem", "ext"] as const;
export type FilePlaceholder = (typeof FILE_PLACEHOLDERS)[number];

/**
 * One piece of an argument: literal text, a part of the file, every selected
 * path (`{paths}`, a whole argument of its own), or the new file the command
 * writes (`{output:.mov}`).
 */
export type ArgSegment =
  | { type: "text"; text: string }
  | { type: "file"; part: FilePlaceholder }
  | { type: "paths" }
  | { type: "output"; ext: string };

/** An output extension: a dot and a few letters or digits, so it cannot name
 *  another folder or turn the new file into a hidden one. */
const OUTPUT_EXT = /^\.[A-Za-z0-9]{1,16}$/;

/**
 * Splits an argument into its segments. `{{` and `}}` stand for literal
 * braces, so an argument can still hold them. Throws on a brace that opens no
 * known placeholder, so a typo fails when the command is loaded rather than
 * reaching the program as text.
 */
export function parseArg(arg: string): ArgSegment[] {
  const segments: ArgSegment[] = [];
  let text = "";
  const flush = () => {
    if (text) segments.push({ type: "text", text });
    text = "";
  };
  let i = 0;
  while (i < arg.length) {
    const ch = arg[i];
    if ((ch === "{" || ch === "}") && arg[i + 1] === ch) {
      text += ch;
      i += 2;
      continue;
    }
    if (ch === "}") throw new Error(`unmatched "}" in "${arg}"`);
    if (ch !== "{") {
      text += ch;
      i += 1;
      continue;
    }
    const end = arg.indexOf("}", i);
    if (end < 0) throw new Error(`unmatched "{" in "${arg}"`);
    const body = arg.slice(i + 1, end);
    const colon = body.indexOf(":");
    const name = colon < 0 ? body : body.slice(0, colon);
    const param = colon < 0 ? null : body.slice(colon + 1);
    flush();
    if ((FILE_PLACEHOLDERS as readonly string[]).includes(name) && !param) {
      segments.push({ type: "file", part: name as FilePlaceholder });
    } else if (name === "paths" && param === null) {
      segments.push({ type: "paths" });
    } else if (name === "output" && param !== null) {
      if (!OUTPUT_EXT.test(param))
        throw new Error(`"{output:${param}}" needs an extension like ".mov"`);
      segments.push({ type: "output", ext: param });
    } else {
      throw new Error(`unknown placeholder "{${body}}"`);
    }
    i = end + 1;
  }
  flush();
  return segments;
}

/** An absolute path on either platform: "/usr/bin/x", "C:\x", "\\server\x". */
function isAbsoluteProgram(program: string): boolean {
  return (
    program.startsWith("/") ||
    /^[A-Za-z]:[\\/]/.test(program) ||
    program.startsWith("\\\\")
  );
}

export const CommandSchema = z
  .object({
    id: z.string().min(1).max(100),
    name: z.string().min(1).max(200),
    /** An absolute path to an executable, or `{ffmpeg}` / `{ffprobe}`. */
    program: z.string().min(1).max(4096),
    args: z.array(z.string().max(4096)).max(1000),
    /** Where `{output:…}` writes: an absolute folder, or one relative to the
     *  folder of the file being converted. Next to the original without it. */
    outputDir: z.string().max(4096).optional(),
    /** `each`: once per file. `all`: once, with every path in `{paths}`. */
    run: z.enum(["each", "all"]),
    /** The kinds of file the command applies to. */
    kinds: z.array(KindSchema).min(1),
  })
  // A field the user misspelled in commands.json is an error rather than
  // left out without a word.
  .strict()
  .superRefine((command, ctx) => {
    const problem = (message: string, path: (string | number)[]) =>
      ctx.addIssue({ code: "custom", message, path });
    if (
      !isBundledProgram(command.program) &&
      (command.program.includes("{") || !isAbsoluteProgram(command.program))
    ) {
      // A bare name would be looked up on PATH, which differs between the
      // places the app is started from; a placeholder would let a file name
      // choose the program.
      problem("program must be an absolute path, {ffmpeg} or {ffprobe}", [
        "program",
      ]);
    }
    if (/\.(bat|cmd)$/i.test(command.program)) {
      // Node starts these only through cmd.exe, where a file name could
      // change the command line.
      problem(
        ".bat and .cmd files cannot run without a shell; run a PowerShell script with powershell.exe -File instead",
        ["program"],
      );
    }
    let outputs = 0;
    command.args.forEach((arg, index) => {
      let segments: ArgSegment[];
      try {
        segments = parseArg(arg);
      } catch (e) {
        problem((e as Error).message, ["args", index]);
        return;
      }
      for (const segment of segments) {
        if (segment.type === "output") outputs += 1;
        if (
          command.run === "all" &&
          segment.type !== "text" &&
          segment.type !== "paths"
        ) {
          // Which file's name or folder would it be? A command that needs
          // one runs `each`; one that writes a file from several hands
          // `{paths}` to a script of its own.
          problem(`{${placeholderName(segment)}} needs "run": "each"`, [
            "args",
            index,
          ]);
        }
        if (command.run === "each" && segment.type === "paths") {
          problem('{paths} needs "run": "all"', ["args", index]);
        }
      }
      if (
        segments.some((s) => s.type === "paths") &&
        (segments.length > 1 || segments[0].type !== "paths")
      ) {
        // It expands to one argument per file, so it cannot share one.
        problem("{paths} must be an argument of its own", ["args", index]);
      }
    });
    if (outputs > 1) {
      problem("a command writes at most one {output:…}", ["args"]);
    }
    if (command.outputDir !== undefined) {
      const problemOfDir = outputDirProblem(command.outputDir);
      if (problemOfDir) problem(problemOfDir, ["outputDir"]);
      else if (outputs === 0)
        problem("outputDir needs an {output:…} argument", ["outputDir"]);
    }
  });

/** Why `dir` cannot be an outputDir, or null. A file name must not decide
 *  where a file is written, so there are no placeholders, and no "~", which
 *  would be a folder named "~" rather than the home folder. */
function outputDirProblem(dir: string): string | null {
  if (dir === "") return "outputDir is empty";
  if (dir.includes("{") || dir.includes("}"))
    return "outputDir cannot hold placeholders";
  if (dir.startsWith("~")) return 'outputDir cannot start with "~"';
  // "C:out" is relative to the current folder of drive C, whatever that is.
  if (/^[A-Za-z]:(?![\\/])/.test(dir))
    return 'outputDir needs a "\\" after the drive letter';
  return null;
}

function placeholderName(segment: ArgSegment): string {
  switch (segment.type) {
    case "file":
      return segment.part;
    case "output":
      return `output:${segment.ext}`;
    default:
      return segment.type;
  }
}

export type Command = z.infer<typeof CommandSchema>;

/** The `{output:…}` extension a command writes, or null when it writes none. */
export function outputExt(command: Command): string | null {
  for (const arg of command.args) {
    for (const segment of parseArg(arg)) {
      if (segment.type === "output") return segment.ext;
    }
  }
  return null;
}

/** A command as the renderer lists it: what it is called and what it applies
 *  to, not what it runs. */
export interface CommandInfo {
  id: string;
  name: string;
  kinds: Command["kinds"];
  /** Shipped with the app: the renderer shows its name translated. */
  builtIn: boolean;
}

/** The commands to offer and the state of commands.json (commands_list and
 *  the commands:changed event). */
export interface CommandsState {
  /** The built-in commands first, then the user's own in the file's order. */
  commands: CommandInfo[];
  /** Where commands.json is (or would be). */
  file: string;
  problems: CommandFileProblem[];
}

/** Why a command in commands.json was skipped, or (`index` null) why the
 *  file gave none. */
export interface CommandFileProblem {
  /** The command's place in the `commands` list, from 0. */
  index: number | null;
  /** Its id, when it has one to tell it by. */
  id: string | null;
  message: string;
}

/** What a run would write, shown for the user to confirm before it starts
 *  (command_preview). */
export interface CommandPreview {
  commandId: string;
  commandName: string;
  /** How many files the run is on. */
  files: number;
  /** Each output folder, in the order of the files, with the names planned
   *  in it; null for a command that writes no `{output:…}`. "create": made by
   *  the run; "missing": the run would be refused. */
  outputs:
    | {
        folder: string;
        state: "exists" | "create" | "missing";
        names: string[];
      }[]
    | null;
  /** The program, for a command that writes no `{output:…}`: what it creates
   *  or changes is up to it. */
  program: string | null;
  /** The commands.json reading this was worked out from, for command_run
   *  to name (added by the IPC handler). */
  revision: number;
}

/** Finished jobs kept for listing; older ones are forgotten (in main and in
 *  the renderer alike). */
export const KEPT_FINISHED_JOBS = 100;

export type CommandJobState =
  "queued" | "running" | "done" | "failed" | "cancelled";

/**
 * One run of a command: one file of an `each` command, or every file of an
 * `all` one. What the renderer is told, on `command_jobs` and in a
 * `command:jobs` event each time it changes (with the others that changed
 * in the same turn).
 */
export interface CommandJob {
  id: string;
  commandId: string;
  commandName: string;
  files: { workspaceId: string; fileId: number; name: string }[];
  state: CommandJobState;
  /** Why it failed, in a few words; null unless failed. */
  error: string | null;
  /** The end of what the program printed; null unless it ran and failed. */
  output: string | null;
  /** The file name the new file got; null until a run that writes one is done. */
  outputName: string | null;
  /** How far a running job has got, 0 to 1; null when that is not known
   *  (another program than ffmpeg, an `all` command, a file of unknown
   *  duration), or the job is not running. */
  progress: number | null;
}

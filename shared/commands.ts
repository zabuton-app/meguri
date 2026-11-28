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
    /** `each`: once per file. `all`: once, with every path in `{paths}`. */
    run: z.enum(["each", "all"]),
    /** The kinds of file the command applies to. */
    kinds: z.array(KindSchema).min(1),
  })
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
  });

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

/** Finished jobs kept for listing; older ones are forgotten (in main and in
 *  the renderer alike). */
export const KEPT_FINISHED_JOBS = 100;

export type CommandJobState =
  "queued" | "running" | "done" | "failed" | "cancelled";

/**
 * One run of a command: one file of an `each` command, or every file of an
 * `all` one. What the renderer is told, on `command_jobs` and in a
 * `command:job` event each time it changes.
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
}

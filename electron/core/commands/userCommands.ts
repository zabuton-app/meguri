// The user's own commands (#745): <userData>/commands.json, which the user
// edits in their own editor and Meguri reloads when it changes, as it does
// custom.css. The renderer cannot write it: a command names a program to run,
// and only the user, in their editor, decides which. The one write Meguri does
// is copying a built-in command into it, from the built-in's definition here.
// Kept free of the electron import so the tests can drive it on a temp dir.
import fs from "node:fs";
import path from "node:path";
import {
  CommandSchema,
  isBundledProgram,
  type Command,
  type CommandFileProblem,
} from "../../../shared/commands.js";
import log from "../logger.js";
import { watchDirectory } from "../watchDirectory.js";

export const COMMANDS_FILE = "commands.json";

/** What a new file holds: no commands yet. */
const TEMPLATE = `${JSON.stringify({ commands: [] }, null, 2)}\n`;

/** The ids of the commands Meguri ships start with this; a user's own may
 *  not, so the two never meet. */
const BUILTIN_PREFIX = "builtin.";

export interface UserCommands {
  /** The commands that passed every check, in the file's order. */
  commands: Command[];
  /** Why the rest were skipped, or why none were read. */
  problems: CommandFileProblem[];
}

export interface ParseOptions {
  /** Whether commands may start programs outside the app (see
   *  CommandJobsDeps.externalPrograms); when not, one that would is skipped
   *  with a problem rather than listed and refused when run. */
  externalPrograms: boolean;
}

/**
 * The commands in the text of a commands.json. A file that is not JSON, or
 * has no `commands` array, gives none; otherwise a command that fails a check
 * is skipped on its own, so one typo does not take every command away.
 */
export function parseUserCommands(
  text: string,
  { externalPrograms }: ParseOptions,
): UserCommands {
  let data: unknown;
  try {
    data = JSON.parse(withoutBom(text));
  } catch (e) {
    return { commands: [], problems: [fileProblem((e as Error).message)] };
  }
  const list = (data as { commands?: unknown } | null)?.commands;
  if (
    typeof data !== "object" ||
    data === null ||
    Array.isArray(data) ||
    !Array.isArray(list)
  ) {
    return {
      commands: [],
      problems: [fileProblem('the file needs a "commands" list')],
    };
  }
  const commands: Command[] = [];
  const problems: CommandFileProblem[] = [];
  const seen = new Set<string>();
  list.forEach((entry: unknown, index) => {
    const id =
      typeof (entry as { id?: unknown } | null)?.id === "string"
        ? (entry as { id: string }).id
        : null;
    const skip = (message: string) => problems.push({ index, id, message });
    const parsed = CommandSchema.safeParse(entry);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        skip(
          issue.path.length > 0
            ? `${issue.path.join(".")}: ${issue.message}`
            : issue.message,
        );
      }
      return;
    }
    const command = parsed.data;
    if (command.id.startsWith(BUILTIN_PREFIX)) {
      skip(`id: "${BUILTIN_PREFIX}" is kept for the built-in commands`);
    } else if (seen.has(command.id)) {
      skip(`id: "${command.id}" is used by a command before this one`);
    } else if (!externalPrograms && !isBundledProgram(command.program)) {
      skip("program: this build runs only {ffmpeg} and {ffprobe}");
    } else {
      commands.push(command);
    }
    seen.add(command.id);
  });
  return { commands, problems };
}

/** `text` without a leading byte order mark, which Notepad's "UTF-8 with
 *  BOM" and other Windows editors write and JSON.parse refuses. */
function withoutBom(text: string): string {
  return text.startsWith("\uFEFF") ? text.slice(1) : text;
}

function fileProblem(message: string): CommandFileProblem {
  return { index: null, id: null, message };
}

/** The commands in `file`; none, and no problem, when it does not exist. */
export function readUserCommands(
  file: string,
  options: ParseOptions,
): UserCommands {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT")
      return { commands: [], problems: [] };
    log.warn("[commands] failed to read", file, e);
    return {
      commands: [],
      problems: [fileProblem(`cannot read the file: ${(e as Error).message}`)],
    };
  }
  return parseUserCommands(text, options);
}

/** Writes an empty command list unless the file already exists (never
 *  overwrites). */
export function ensureCommandsFile(file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(file, TEMPLATE, { flag: "wx" });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
  }
}

/**
 * Appends a copy of the built-in `builtIn` to `file`, under an id of the
 * user's kind ("pcm-mov", or "pcm-mov-2" when that is taken) and `name`.
 * Refuses a file that is not a JSON object with a `commands` list rather
 * than replace what the user wrote. Returns the new command's id.
 */
export function copyBuiltinCommand(
  file: string,
  builtIn: Command,
  name: string,
): string {
  ensureCommandsFile(file);
  const text = fs.readFileSync(file, "utf8");
  let data: { commands?: unknown };
  try {
    data = JSON.parse(withoutBom(text)) as { commands?: unknown };
  } catch {
    throw new Error("commands.json is not valid JSON; fix it first");
  }
  if (
    typeof data !== "object" ||
    data === null ||
    Array.isArray(data) ||
    !Array.isArray(data.commands)
  ) {
    throw new Error('commands.json needs a "commands" list; fix it first');
  }
  const list = data.commands as unknown[];
  const taken = new Set(
    list.map((entry) => (entry as { id?: unknown } | null)?.id),
  );
  const base = builtIn.id.startsWith(BUILTIN_PREFIX)
    ? builtIn.id.slice(BUILTIN_PREFIX.length)
    : builtIn.id;
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  list.push({ ...builtIn, id, name });
  // Through a temporary file and a rename, so the watcher, or a crash, never
  // sees half a file.
  const tmp = path.join(path.dirname(file), `.${COMMANDS_FILE}.tmp`);
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
  fs.renameSync(tmp, file);
  return id;
}

/** Calls `onChange` after the file is created, saved or deleted. Returns a
 *  function that stops watching. */
export function watchUserCommands(
  file: string,
  onChange: () => void,
): () => void {
  const name = path.basename(file);
  return watchDirectory(
    path.dirname(file),
    (entry) => entry === null || entry === name,
    onChange,
  );
}

// Turns a command's arguments into the argument array the program gets.
import path from "node:path";
import {
  parseArg,
  type Command,
  type FilePlaceholder,
} from "../../../shared/commands.js";

export interface ArgValues {
  /** The selected files, as absolute paths: one for `each`, all for `all`. */
  files: string[];
  /** Where the program writes `{output:…}`; null when the command has none. */
  output: string | null;
}

function filePart(file: string, part: FilePlaceholder): string {
  switch (part) {
    case "path":
      return file;
    case "dir":
      return path.dirname(file);
    case "name":
      return path.basename(file);
    case "stem":
      return path.parse(file).name;
    case "ext":
      return path.extname(file);
  }
}

/**
 * The program's arguments. Each stays one argument however many spaces or
 * quotes a file name holds, since the program is started without a shell;
 * only `{paths}` becomes several, one per file.
 */
export function expandArgs(command: Command, values: ArgValues): string[] {
  const out: string[] = [];
  for (const arg of command.args) {
    const segments = parseArg(arg);
    if (segments.length === 1 && segments[0].type === "paths") {
      out.push(...values.files);
      continue;
    }
    if (
      segments.length === 1 &&
      segments[0].type === "file" &&
      segments[0].part === "name"
    ) {
      // A name starting with "-" would read as an option (#758), and one with a
      // "scheme:" prefix ("tcp:…", "http:…") as a URL to FFmpeg. The program
      // runs in the file's folder (jobs.ts), so "./" names the same file and
      // rules out both. Only a whole-argument {name} is guarded: it can only be
      // the file. {stem}, or {name} inside a longer argument, may be a value
      // that is not a path ("--title", "{stem}"), which "./" would change; the
      // guide says so and suggests {path} for inputs.
      out.push(`.${path.sep}${path.basename(values.files[0])}`);
      continue;
    }
    let text = "";
    for (const segment of segments) {
      switch (segment.type) {
        case "text":
          text += segment.text;
          break;
        case "file":
          text += filePart(values.files[0], segment.part);
          break;
        case "output":
          if (values.output === null) throw new Error("no output path");
          text += values.output;
          break;
        case "paths":
          // CommandSchema keeps {paths} an argument of its own.
          throw new Error("{paths} must be an argument of its own");
      }
    }
    out.push(text);
  }
  return out;
}

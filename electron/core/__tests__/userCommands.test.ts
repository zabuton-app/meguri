// The user's commands.json (#745): what is read from it, what is skipped and
// why, and copying a built-in command into it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Command } from "../../../shared/commands.js";
import {
  COMMANDS_FILE,
  copyBuiltinCommand,
  ensureCommandsFile,
  parseUserCommands,
  readUserCommands,
} from "../commands/userCommands.js";

const OPTIONS = { externalPrograms: true };

const GIF = {
  id: "my.gif",
  name: "Make a GIF",
  program: "{ffmpeg}",
  args: ["-i", "{path}", "{output:.gif}"],
  run: "each",
  kinds: ["video"],
};

const BUILTIN: Command = {
  id: "builtin.pcm-mov",
  name: "Convert audio to PCM (MOV)",
  program: "{ffmpeg}",
  args: ["-i", "{path}", "-c:a", "pcm_s16le", "{output:.mov}"],
  run: "each",
  kinds: ["video"],
};

function parse(data: unknown, options = OPTIONS) {
  return parseUserCommands(JSON.stringify(data), options);
}

let dir = "";
let file = "";

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-user-commands-"));
  file = path.join(dir, COMMANDS_FILE);
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("parseUserCommands", () => {
  it("reads a file saved with a byte order mark (#758)", () => {
    // Notepad's "UTF-8 with BOM", and other Windows editors.
    const text = `\uFEFF${JSON.stringify({ commands: [GIF] })}`;
    expect(parseUserCommands(text, OPTIONS)).toEqual({
      commands: [GIF],
      problems: [],
    });
  });

  it("reads the commands in a commands list", () => {
    expect(parse({ commands: [GIF] })).toEqual({
      commands: [GIF],
      problems: [],
    });
  });

  it.each([
    ["not JSON", "{ commands: ["],
    ["a list", "[]"],
    ["no commands list", '{"command": []}'],
    ["null", "null"],
  ])("reads none from %s, and says why", (_, text) => {
    const { commands, problems } = parseUserCommands(text, OPTIONS);
    expect(commands).toEqual([]);
    expect(problems).toHaveLength(1);
    expect(problems[0].index).toBeNull();
  });

  it("skips only the command that fails a check, naming it and the field", () => {
    const { commands, problems } = parse({
      commands: [{ ...GIF, id: "bad", outputDir: "~/out" }, GIF],
    });
    expect(commands).toEqual([GIF]);
    expect(problems).toEqual([
      {
        index: 0,
        id: "bad",
        message: 'outputDir: outputDir cannot start with "~"',
      },
    ]);
  });

  it("skips a repeated id and one of the built-ins' kind", () => {
    const { commands, problems } = parse({
      commands: [GIF, { ...GIF, name: "Again" }, { ...GIF, id: "builtin.x" }],
    });
    expect(commands).toEqual([GIF]);
    expect(problems.map((p) => p.index)).toEqual([1, 2]);
  });

  it("skips a command that starts another program when the build cannot", () => {
    const { commands, problems } = parse(
      { commands: [GIF, { ...GIF, id: "ext", program: "/usr/bin/convert" }] },
      { externalPrograms: false },
    );
    expect(commands).toEqual([GIF]);
    expect(problems).toHaveLength(1);
  });
});

describe("readUserCommands", () => {
  it("reads none, without a problem, when there is no file", () => {
    expect(readUserCommands(file, OPTIONS)).toEqual({
      commands: [],
      problems: [],
    });
  });

  it("reads the file", () => {
    fs.writeFileSync(file, JSON.stringify({ commands: [GIF] }));
    expect(readUserCommands(file, OPTIONS).commands).toEqual([GIF]);
  });
});

describe("ensureCommandsFile", () => {
  it("writes an empty list once, never over what is there", () => {
    ensureCommandsFile(file);
    expect(readUserCommands(file, OPTIONS)).toEqual({
      commands: [],
      problems: [],
    });
    fs.writeFileSync(file, "mine");
    ensureCommandsFile(file);
    expect(fs.readFileSync(file, "utf8")).toBe("mine");
  });
});

describe("copyBuiltinCommand", () => {
  it("appends the built-in under an id of the user's kind", () => {
    fs.writeFileSync(file, JSON.stringify({ commands: [GIF] }));
    expect(copyBuiltinCommand(file, BUILTIN, "PCM (copy)")).toBe("pcm-mov");
    expect(copyBuiltinCommand(file, BUILTIN, "PCM (copy)")).toBe("pcm-mov-2");
    const { commands, problems } = readUserCommands(file, OPTIONS);
    expect(problems).toEqual([]);
    expect(commands.map((c) => c.id)).toEqual([
      "my.gif",
      "pcm-mov",
      "pcm-mov-2",
    ]);
    expect(commands[1]).toEqual({
      ...BUILTIN,
      id: "pcm-mov",
      name: "PCM (copy)",
    });
  });

  it("copies into a file saved with a byte order mark (#758)", () => {
    fs.writeFileSync(file, `\uFEFF${JSON.stringify({ commands: [GIF] })}`);
    expect(copyBuiltinCommand(file, BUILTIN, "PCM")).toBe("pcm-mov");
    expect(readUserCommands(file, OPTIONS).commands.map((c) => c.id)).toEqual([
      "my.gif",
      "pcm-mov",
    ]);
  });

  it("creates the file when there is none", () => {
    copyBuiltinCommand(file, BUILTIN, "PCM");
    expect(readUserCommands(file, OPTIONS).commands).toHaveLength(1);
  });

  it("refuses a broken file rather than replace it", () => {
    fs.writeFileSync(file, "{ broken");
    expect(() => copyBuiltinCommand(file, BUILTIN, "PCM")).toThrow(
      /fix it first/,
    );
    expect(fs.readFileSync(file, "utf8")).toBe("{ broken");
  });
});

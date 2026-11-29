// What a command definition may say (#743): the checks run when a command is
// loaded, so a mistake fails there rather than reaching the program.
import { describe, expect, it } from "vitest";
import {
  CommandSchema,
  outputExt,
  parseArg,
  type Command,
} from "../../../shared/commands.js";
import { ChannelInputs } from "../../../shared/ipc/channels.js";
import { MAX_BULK_FILES } from "../../../shared/tags.js";

function command(over: Partial<Command> = {}): Command {
  return {
    id: "c",
    name: "C",
    program: "{ffmpeg}",
    args: ["-i", "{path}", "{output:.mov}"],
    run: "each",
    kinds: ["video"],
    ...over,
  };
}

function problems(over: Partial<Command>): string[] {
  const parsed = CommandSchema.safeParse(command(over));
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message);
}

describe("parseArg", () => {
  it("splits text and placeholders", () => {
    expect(parseArg("-o={stem}{ext}")).toEqual([
      { type: "text", text: "-o=" },
      { type: "file", part: "stem" },
      { type: "file", part: "ext" },
    ]);
    expect(parseArg("{output:.mov}")).toEqual([
      { type: "output", ext: ".mov" },
    ]);
    expect(parseArg("{paths}")).toEqual([{ type: "paths" }]);
  });

  it("reads doubled braces as literal ones", () => {
    expect(parseArg("{{a}}")).toEqual([{ type: "text", text: "{a}" }]);
  });

  it.each([
    "{nope}",
    "{path",
    "a}",
    "{output}",
    "{output:mov}",
    "{output:./x}",
    "{path:x}",
  ])("refuses %j", (arg) => {
    expect(() => parseArg(arg)).toThrow();
  });
});

describe("CommandSchema", () => {
  it("accepts a valid command", () => {
    expect(problems({})).toEqual([]);
  });

  it.each(["/usr/bin/x", "C:\\tools\\x.exe", "\\\\server\\x.exe", "{ffprobe}"])(
    "accepts the program %j",
    (program) => {
      expect(problems({ program })).toEqual([]);
    },
  );

  it.each(["ffmpeg", "./x", "{path}", "/bin/{name}"])(
    "refuses the program %j",
    (program) => {
      expect(problems({ program })).not.toEqual([]);
    },
  );

  it("keeps the file placeholders and {output} to each commands", () => {
    expect(problems({ run: "all", args: ["{path}"] })).not.toEqual([]);
    expect(problems({ run: "all", args: ["{output:.mov}"] })).not.toEqual([]);
    expect(problems({ run: "all", args: ["-x", "{paths}"] })).toEqual([]);
  });

  it("keeps {paths} to all commands, as an argument of its own", () => {
    expect(problems({ run: "each", args: ["{paths}"] })).not.toEqual([]);
    expect(problems({ run: "all", args: ["-i={paths}"] })).not.toEqual([]);
  });

  it("allows one {output} at most", () => {
    expect(problems({ args: ["{output:.mov}", "{output:.mp4}"] })).not.toEqual(
      [],
    );
  });

  it("names the argument a problem is in", () => {
    const parsed = CommandSchema.safeParse(command({ args: ["-i", "{nope}"] }));
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0].path).toEqual(["args", 1]);
  });
});

describe("CommandSchema outputDir (#745)", () => {
  it.each([
    "converted",
    "../out",
    "/home/me/Videos/Converted",
    "C:\\Users\\me\\Converted",
    "\\\\server\\share",
  ])("accepts %j", (outputDir) => {
    expect(problems({ outputDir })).toEqual([]);
  });

  it.each([
    ["", "empty"],
    ["~/Videos", "~"],
    ["{dir}/out", "placeholder"],
    ["out}", "brace"],
    ["C:out", "drive-relative"],
  ])("refuses %j (%s)", (outputDir) => {
    expect(problems({ outputDir })).not.toEqual([]);
  });

  it("needs a command that writes {output:…}", () => {
    expect(problems({ outputDir: "out", args: ["{path}"] })).toEqual([
      "outputDir needs an {output:…} argument",
    ]);
  });
});

describe("CommandSchema in a file the user writes (#745)", () => {
  it("refuses a field it does not know, so a misspelled one is not ignored", () => {
    const parsed = CommandSchema.safeParse({ ...command(), outputdir: "out" });
    expect(parsed.success).toBe(false);
  });

  it.each(["C:\\scripts\\a.bat", "C:\\scripts\\a.CMD"])(
    "refuses %j and says what to run instead",
    (program) => {
      expect(problems({ program }).join(" ")).toContain("powershell.exe -File");
    },
  );
});

describe("outputExt", () => {
  it("is the extension of {output}, or null", () => {
    expect(outputExt(command())).toBe(".mov");
    expect(outputExt(command({ args: ["{path}"] }))).toBeNull();
  });
});

describe("command_run payload", () => {
  it("names the reading of commands.json it was confirmed against (#758)", () => {
    expect(
      ChannelInputs.command_run.safeParse({
        commandId: "c",
        targets: [{ workspaceId: "w", fileId: 1 }],
      }).success,
    ).toBe(false);
  });

  it("takes a command id and file targets, nothing it would run", () => {
    const ok = ChannelInputs.command_run.safeParse({
      commandId: "c",
      targets: [{ workspaceId: "w", fileId: 1 }],
      revision: 0,
    });
    expect(ok.success).toBe(true);
    const extra = ChannelInputs.command_run.safeParse({
      commandId: "c",
      targets: [{ workspaceId: "w", fileId: 1 }],
      revision: 0,
      program: "/bin/sh",
    });
    expect(extra.success && "program" in extra.data).toBe(false);
  });

  it("keeps the files in the order they were picked, across workspaces (#758)", () => {
    const targets = [
      { workspaceId: "a", fileId: 1 },
      { workspaceId: "b", fileId: 1 },
      { workspaceId: "a", fileId: 2 },
    ];
    for (const channel of ["command_run", "command_preview"] as const) {
      const parsed = ChannelInputs[channel].safeParse({
        commandId: "c",
        targets,
        revision: 0,
      });
      expect(parsed.data?.targets).toEqual(targets);
    }
  });

  it.each([
    ["none", []],
    [
      "too many",
      Array.from({ length: MAX_BULK_FILES + 1 }, (_, i) => ({
        workspaceId: "w",
        fileId: i + 1,
      })),
    ],
    [
      "a workspace id past its length",
      [{ workspaceId: "w".repeat(1000), fileId: 1 }],
    ],
    ["an id that is not a file's", [{ workspaceId: "w", fileId: 0 }]],
  ])("refuses %s", (_, targets) => {
    expect(
      ChannelInputs.command_run.safeParse({
        commandId: "c",
        targets,
        revision: 0,
      }).success,
    ).toBe(false);
  });
});

describe("BUILTIN_COMMANDS", () => {
  it("are valid commands with distinct ids", async () => {
    const { BUILTIN_COMMANDS } = await import("../commands/builtins.js");
    for (const builtIn of BUILTIN_COMMANDS) {
      expect(CommandSchema.safeParse(builtIn).error?.issues ?? []).toEqual([]);
    }
    const ids = BUILTIN_COMMANDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

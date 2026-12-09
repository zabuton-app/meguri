import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Command } from "../../../shared/commands.js";
import { expandArgs } from "../commands/args.js";

function command(args: string[], run: Command["run"] = "each"): Command {
  return {
    id: "c",
    name: "C",
    program: "{ffmpeg}",
    args,
    run,
    kinds: ["video"],
  };
}

const FILE = path.join(path.sep, "media", "a b; rm -rf", "clip 'x'.mp4");

describe("expandArgs", () => {
  it("fills the parts of the file, each staying one argument", () => {
    expect(
      expandArgs(command(["{path}", "{dir}", "{name}", "{stem}", "{ext}"]), {
        files: [FILE],
        output: null,
      }),
    ).toEqual([
      FILE,
      path.dirname(FILE),
      `.${path.sep}clip 'x'.mp4`,
      "clip 'x'",
      ".mp4",
    ]);
  });

  it("fills placeholders inside text and keeps literal braces", () => {
    expect(
      expandArgs(command(["-o={stem}.txt", "{{x}}"]), {
        files: [FILE],
        output: null,
      }),
    ).toEqual(["-o=clip 'x'.txt", "{x}"]);
  });

  it("puts the output path where {output} is", () => {
    expect(
      expandArgs(command(["-i", "{path}", "{output:.mov}"]), {
        files: [FILE],
        output: "/media/.tmp.mov",
      }),
    ).toEqual(["-i", FILE, "/media/.tmp.mov"]);
  });

  it("keeps a whole-argument {name} starting with - from reading as an option", () => {
    const dashed = path.join(path.sep, "media", "-y.mp4");
    expect(
      expandArgs(command(["{name}", "x={name}", "{path}"]), {
        files: [dashed],
        output: null,
      }),
    ).toEqual([`.${path.sep}-y.mp4`, "x=-y.mp4", dashed]);
  });

  it("keeps a whole-argument {name} with a colon from reading as a URL", () => {
    // Windows forbids ":" in file names, so this one is POSIX-only in practice;
    // the "./" prefix is the same on both.
    const urlLike = path.join(path.sep, "media", "tcp:example.com:80.mp4");
    expect(
      expandArgs(command(["-i", "{name}", "x={name}"]), {
        files: [urlLike],
        output: null,
      }),
    ).toEqual([
      "-i",
      `.${path.sep}tcp:example.com:80.mp4`,
      "x=tcp:example.com:80.mp4",
    ]);
  });

  it("expands {paths} to one argument per file", () => {
    expect(
      expandArgs(command(["-a", "{paths}", "-z"], "all"), {
        files: ["/x/1.mp4", "/x/2.mp4"],
        output: null,
      }),
    ).toEqual(["-a", "/x/1.mp4", "/x/2.mp4", "-z"]);
  });
});

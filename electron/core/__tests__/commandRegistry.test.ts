// The commands there are (#745) and which reading of commands.json they come
// from (#758): a run confirmed against one reading is refused after another.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Command } from "../../../shared/commands.js";
import { CommandRegistry } from "../commands/registry.js";

const BUILTIN: Command = {
  id: "builtin.x",
  name: "X",
  program: "{ffmpeg}",
  args: ["-i", "{path}", "{output:.mov}"],
  run: "each",
  kinds: ["video"],
};

let dir = "";
let file = "";

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-command-registry-"));
  file = path.join(dir, "commands.json");
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function write(commands: unknown[]) {
  fs.writeFileSync(file, JSON.stringify({ commands }));
}

describe("CommandRegistry", () => {
  it("has the built-in commands first, then the user's", () => {
    write([{ ...BUILTIN, id: "mine", name: "Mine" }]);
    const registry = new CommandRegistry(file, { externalPrograms: true }, [
      BUILTIN,
    ]);
    expect(registry.state().commands.map((c) => [c.id, c.builtIn])).toEqual([
      ["builtin.x", true],
      ["mine", false],
    ]);
    expect(registry.get("mine")?.name).toBe("Mine");
  });

  it("refuses a run confirmed against an earlier reading of the file", () => {
    write([{ ...BUILTIN, id: "mine", name: "Mine" }]);
    const registry = new CommandRegistry(file, { externalPrograms: true }, [
      BUILTIN,
    ]);
    const confirmed = registry.revision;
    expect(() => registry.assertRevision(confirmed)).not.toThrow();
    write([{ ...BUILTIN, id: "mine", name: "Mine", program: "/bin/other" }]);
    registry.reload();
    expect(() => registry.assertRevision(confirmed)).toThrow(/changed/);
    expect(() => registry.assertRevision(registry.revision)).not.toThrow();
  });
});

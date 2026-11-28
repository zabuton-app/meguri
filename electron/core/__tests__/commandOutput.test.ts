// Where a command's {output:…} file goes (#743): a hidden temporary name while
// it is written, then the first free real name, never over an existing file.
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MissingOutputError, pendingOutput } from "../commands/output.js";

let dir = "";
let original = "";

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-command-output-"));
  original = path.join(dir, "clip.mp4");
  fs.writeFileSync(original, "original");
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("pendingOutput", () => {
  it("writes to a hidden name next to the original that keeps the extension", () => {
    const out = pendingOutput(original, ".mov");
    expect(path.dirname(out.tmp)).toBe(dir);
    expect(path.basename(out.tmp)).toMatch(
      /^\.clip\.meguri-part-[0-9a-f]+\.mov$/,
    );
  });

  it("moves the written file to the real name", async () => {
    const out = pendingOutput(original, ".mov");
    fs.writeFileSync(out.tmp, "new");
    const final = await out.finalize();
    expect(final).toBe(path.join(dir, "clip.mov"));
    expect(fs.readFileSync(final, "utf8")).toBe("new");
    expect(fs.existsSync(out.tmp)).toBe(false);
  });

  it("never overwrites an existing file, the original included", async () => {
    fs.writeFileSync(path.join(dir, "clip (1).mp4"), "other");
    const out = pendingOutput(original, ".mp4");
    fs.writeFileSync(out.tmp, "new");
    const final = await out.finalize();
    expect(final).toBe(path.join(dir, "clip (2).mp4"));
    expect(fs.readFileSync(original, "utf8")).toBe("original");
    expect(fs.readFileSync(path.join(dir, "clip (1).mp4"), "utf8")).toBe(
      "other",
    );
  });

  it("falls back to a checked rename where hard links fail", async () => {
    const eperm = Object.assign(new Error("EPERM"), { code: "EPERM" });
    vi.spyOn(fsp, "link").mockRejectedValue(eperm);
    fs.writeFileSync(path.join(dir, "clip.mov"), "existing");
    const out = pendingOutput(original, ".mov");
    fs.writeFileSync(out.tmp, "new");
    const final = await out.finalize();
    expect(final).toBe(path.join(dir, "clip (1).mov"));
    expect(fs.readFileSync(path.join(dir, "clip.mov"), "utf8")).toBe(
      "existing",
    );
    expect(fs.readFileSync(final, "utf8")).toBe("new");
    expect(fs.existsSync(out.tmp)).toBe(false);
  });

  it("reports a program that wrote nothing", async () => {
    await expect(
      pendingOutput(original, ".mov").finalize(),
    ).rejects.toBeInstanceOf(MissingOutputError);
  });

  it("discards what was written, and nothing else", async () => {
    const out = pendingOutput(original, ".mov");
    await out.discard();
    fs.writeFileSync(out.tmp, "partial");
    await out.discard();
    expect(fs.readdirSync(dir)).toEqual(["clip.mp4"]);
  });
});

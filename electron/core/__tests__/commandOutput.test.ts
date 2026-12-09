// Where a command's {output:…} file goes (#743): a hidden temporary name while
// it is written, then the first free real name, never over an existing file.
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MissingOutputError,
  OutputFolderError,
  outputFolder,
  outputFolderState,
  pendingOutput,
  planOutputNames,
  prepareOutputFolder,
  removeLeftovers,
} from "../commands/output.js";
import { linkDirSync } from "./symlink.js";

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
    expect(path.basename(out.tmp)).toMatch(/^\.meguri-part-[0-9a-f]+\.mov$/);
  });

  it("converts a file whose name is as long as the system allows (#758)", async () => {
    // About 240 bytes in UTF-8: with the stem in it, the temporary name went
    // past the 255-byte limit while the final name fits.
    const stem = "あ".repeat(80);
    const long = path.join(dir, `${stem}.mp4`);
    fs.writeFileSync(long, "original");
    const out = pendingOutput(long, ".mov");
    fs.writeFileSync(out.tmp, "new");
    expect(await out.finalize()).toBe(path.join(dir, `${stem}.mov`));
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

  it("keeps the new file when the temporary name cannot be removed after", async () => {
    // An antivirus holding the file on Windows, say.
    const ebusy = Object.assign(new Error("EBUSY"), { code: "EBUSY" });
    vi.spyOn(fsp, "unlink").mockRejectedValueOnce(ebusy);
    const out = pendingOutput(original, ".mov");
    fs.writeFileSync(out.tmp, "new");
    const final = await out.finalize();
    expect(final).toBe(path.join(dir, "clip.mov"));
    expect(fs.readFileSync(final, "utf8")).toBe("new");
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

describe("output folder (#745)", () => {
  it("is the original's folder, or outputDir from there or absolute", () => {
    expect(outputFolder(original)).toBe(dir);
    expect(outputFolder(original, "converted")).toBe(
      path.join(dir, "converted"),
    );
    expect(outputFolder(original, "../out")).toBe(
      path.join(path.dirname(dir), "out"),
    );
    const abs = path.join(os.tmpdir(), "elsewhere");
    expect(outputFolder(original, abs)).toBe(abs);
  });

  it("creates a missing relative folder", async () => {
    const target = outputFolder(original, "converted/sub");
    expect(await outputFolderState(target, "converted/sub")).toBe("create");
    await prepareOutputFolder(target, "converted/sub");
    expect(fs.statSync(target).isDirectory()).toBe(true);
    expect(await outputFolderState(target, "converted/sub")).toBe("exists");
  });

  it("refuses a missing relative folder that climbs out of the file's (#758)", async () => {
    // It may reach a mount point as an absolute one may.
    const climbs = path.join("..", path.basename(dir), "not-mounted", "out");
    const target = outputFolder(original, climbs);
    expect(await outputFolderState(target, climbs)).toBe("missing");
    await expect(prepareOutputFolder(target, climbs)).rejects.toBeInstanceOf(
      OutputFolderError,
    );
    expect(fs.existsSync(path.join(dir, "not-mounted"))).toBe(false);
    // One that only looks like it climbs stays inside.
    const inside = path.join("a", "..", "b");
    expect(
      await outputFolderState(outputFolder(original, inside), inside),
    ).toBe("create");
  });

  it("uses a relative folder that climbs out when it is there", async () => {
    const target = outputFolder(original, "..");
    expect(await outputFolderState(target, "..")).toBe("exists");
  });

  it("refuses a missing absolute folder rather than creating it", async () => {
    const abs = path.join(dir, "not-mounted", "Converted");
    expect(await outputFolderState(abs, abs)).toBe("missing");
    await expect(prepareOutputFolder(abs, abs)).rejects.toBeInstanceOf(
      OutputFolderError,
    );
    expect(fs.existsSync(path.join(dir, "not-mounted"))).toBe(false);
  });

  it("refuses a file where the folder should be", async () => {
    const file = path.join(dir, "taken");
    fs.writeFileSync(file, "");
    expect(await outputFolderState(file, file)).toBe("missing");
  });

  it("stops at a file where a relative folder would be made", async () => {
    fs.writeFileSync(path.join(dir, "converted"), "");
    const target = outputFolder(original, "converted");
    expect(await outputFolderState(target, "converted")).toBe("missing");
    await expect(
      prepareOutputFolder(target, "converted"),
    ).rejects.toBeInstanceOf(OutputFolderError);
  });

  it("stops at a file part way down a relative folder (#758)", async () => {
    fs.writeFileSync(path.join(dir, "converted"), "");
    const target = outputFolder(original, "converted/proxies");
    expect(await outputFolderState(target, "converted/proxies")).toBe(
      "missing",
    );
  });

  // A directory link, so no symlink privilege is needed (linkDirSync).
  it("refuses a relative folder that a link leads out of the file's", async () => {
    const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-out-"));
    try {
      linkDirSync(elsewhere, path.join(dir, "converted"));
      for (const outputDir of ["converted", "converted/sub"]) {
        const target = outputFolder(original, outputDir);
        expect(await outputFolderState(target, outputDir)).toBe("missing");
        await expect(
          prepareOutputFolder(target, outputDir),
        ).rejects.toBeInstanceOf(OutputFolderError);
      }
      expect(fs.readdirSync(elsewhere)).toEqual([]);
    } finally {
      fs.rmSync(elsewhere, { recursive: true, force: true });
    }
  });

  it("returns the folder's canonical path, following a link that stays inside", async () => {
    fs.mkdirSync(path.join(dir, "real"));
    linkDirSync(path.join(dir, "real"), path.join(dir, "converted"));
    const target = outputFolder(original, "converted");
    expect(await outputFolderState(target, "converted")).toBe("exists");
    const realDir =
      process.platform === "darwin"
        ? fs.realpathSync.native(dir)
        : fs.realpathSync(dir);
    expect(await prepareOutputFolder(target, "converted")).toBe(
      path.join(realDir, "real"),
    );
  });

  it("writes the temporary and the final file into the folder", async () => {
    const target = path.join(dir, "converted");
    fs.mkdirSync(target);
    const out = pendingOutput(original, ".mov", target);
    expect(path.dirname(out.tmp)).toBe(target);
    fs.writeFileSync(out.tmp, "new");
    expect(await out.finalize()).toBe(path.join(target, "clip.mov"));
  });
});

describe("planOutputNames (#745)", () => {
  it("skips names already there and names taken earlier in the run", async () => {
    const other = path.join(dir, "b");
    fs.mkdirSync(other);
    const second = path.join(other, "clip.mp4");
    fs.writeFileSync(path.join(dir, "clip.mov"), "");
    expect(
      await planOutputNames([original, second], [dir, dir], ".mov"),
    ).toEqual(["clip (1).mov", "clip (2).mov"]);
  });

  it("plans each folder apart", async () => {
    const a = path.join(dir, "a");
    const b = path.join(dir, "b");
    expect(await planOutputNames([original, original], [a, b], ".mov")).toEqual(
      ["clip.mov", "clip.mov"],
    );
  });

  it("names what finalize then gives", async () => {
    const [planned] = await planOutputNames([original], [dir], ".mov");
    const out = pendingOutput(original, ".mov");
    fs.writeFileSync(out.tmp, "new");
    expect(path.basename(await out.finalize())).toBe(planned);
  });
});

describe("removeLeftovers (#758)", () => {
  it("removes what an earlier run left, and nothing else", async () => {
    const left = pendingOutput(original, ".mov");
    fs.writeFileSync(left.tmp, "half");
    const keep = [".meguri-part-notours.mov", ".hidden", "clip.mov"];
    for (const name of keep) fs.writeFileSync(path.join(dir, name), "");
    await removeLeftovers(dir);
    expect(fs.existsSync(left.tmp)).toBe(false);
    expect(fs.readdirSync(dir).sort()).toEqual([...keep, "clip.mp4"].sort());
  });

  it("leaves a folder that is not there alone", async () => {
    await expect(
      removeLeftovers(path.join(dir, "gone")),
    ).resolves.toBeUndefined();
  });
});

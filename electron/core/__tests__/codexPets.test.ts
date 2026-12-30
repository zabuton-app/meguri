// Pets in the Codex format: which folders count as a pet, what is refused, and
// that an id can never lead outside the two pets folders.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CAN_SYMLINK } from "./symlink.js";

vi.mock("electron", () => ({ app: { getPath: () => os.tmpdir() } }));

const { findPetSheet, listPets, petRoots } = await import("../codexPets.js");
const { default: log } = await import("../logger.js");

let base = "";
let roots = { meguri: "", codex: "" };

beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-pets-"));
  roots = {
    meguri: path.join(base, "meguri", "pets"),
    codex: path.join(base, "codex", "pets"),
  };
});

afterEach(() => {
  fs.rmSync(base, { recursive: true, force: true });
});

/** A pet's folder; `manifest` is written as it is when it is a string. */
function pet(
  root: string,
  folder: string,
  manifest: unknown = { displayName: folder },
  sheet = "spritesheet.webp",
): string {
  const dir = path.join(root, folder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "pet.json"),
    typeof manifest === "string" ? manifest : JSON.stringify(manifest),
  );
  const file = path.join(dir, sheet);
  fs.writeFileSync(file, "sheet");
  return file;
}

const ids = async () => (await listPets(roots)).map((p) => p.id);

describe("petRoots", () => {
  it("reads CODEX_HOME, and ~/.codex when it is unset or empty", () => {
    expect(petRoots("/d", { CODEX_HOME: "/c" }, "/h")).toEqual({
      meguri: path.join("/d", "pets"),
      codex: path.join("/c", "pets"),
    });
    const fallback = path.join("/h", ".codex", "pets");
    expect(petRoots("/d", { CODEX_HOME: "" }, "/h").codex).toBe(fallback);
    expect(petRoots("/d", {}, "/h").codex).toBe(fallback);
  });
});

describe("listPets", () => {
  it("lists the pets of both folders, telling them apart by source", async () => {
    pet(roots.meguri, "cat", { displayName: "Cat" });
    pet(roots.codex, "cat", { displayName: "Cat" });
    pet(roots.codex, "ant", { displayName: "Ant" });
    expect(
      (await listPets(roots)).map(({ id, source, name }) => [id, source, name]),
    ).toEqual([
      ["codex:ant", "codex", "Ant"],
      ["codex:cat", "codex", "Cat"],
      ["meguri:cat", "meguri", "Cat"],
    ]);
  });

  it("is empty and creates nothing when the folders are missing", async () => {
    expect(await listPets(roots)).toEqual([]);
    expect(fs.existsSync(roots.codex)).toBe(false);
    expect(fs.existsSync(roots.meguri)).toBe(false);
  });

  it.each([{}, { displayName: "  " }, { displayName: 42 }])(
    "falls back to the folder name for %j",
    async (manifest) => {
      pet(roots.meguri, "robot", manifest);
      expect((await listPets(roots))[0].name).toBe("robot");
    },
  );

  it("cuts a long name to 64 characters", async () => {
    pet(roots.meguri, "robot", { displayName: "x".repeat(80) });
    expect((await listPets(roots))[0].name).toBe("x".repeat(64));
  });

  it("accepts the sheet the manifest names", async () => {
    pet(roots.meguri, "robot", { spritesheetPath: "art.png" }, "art.png");
    expect(await ids()).toEqual(["meguri:robot"]);
  });

  it("reads a manifest with a byte order mark", async () => {
    pet(roots.meguri, "robot", '\uFEFF{"displayName":"Robot"}');
    expect((await listPets(roots))[0].name).toBe("Robot");
  });

  it.each(["null", "[]", "{", '"x"'])(
    "skips a manifest of %s and keeps the others",
    async (manifest) => {
      pet(roots.meguri, "bad", manifest);
      pet(roots.meguri, "good");
      expect(await ids()).toEqual(["meguri:good"]);
    },
  );

  it("skips stray files and folders that hold no pet", async () => {
    pet(roots.meguri, "good");
    fs.writeFileSync(path.join(roots.meguri, "notes.txt"), "");
    fs.mkdirSync(path.join(roots.meguri, "empty"));
    expect(await ids()).toEqual(["meguri:good"]);
  });

  it("skips a manifest over 64 KB", async () => {
    pet(roots.meguri, "big", { description: "x".repeat(64 * 1024) });
    expect(await ids()).toEqual([]);
  });

  it("skips a sheet over 20 MB", async () => {
    fs.truncateSync(pet(roots.meguri, "big"), 20 * 1024 * 1024 + 1);
    expect(await ids()).toEqual([]);
  });

  it.each(["../other/spritesheet.webp", "sheet.gif", "sub.png", "gone.png", 7])(
    "refuses the spritesheetPath %s",
    async (spritesheetPath) => {
      const dir = path.dirname(pet(roots.meguri, "bad", { spritesheetPath }));
      fs.writeFileSync(path.join(dir, "sheet.gif"), "sheet");
      fs.mkdirSync(path.join(dir, "sub.png"));
      pet(roots.meguri, "other");
      expect(await ids()).toEqual(["meguri:other"]);
    },
  );

  it("refuses an absolute spritesheetPath outside the folder", async () => {
    const outside = path.join(base, "outside.png");
    fs.writeFileSync(outside, "sheet");
    pet(roots.meguri, "bad", { spritesheetPath: outside });
    expect(await ids()).toEqual([]);
  });

  // On Windows merely looking at \\\\host\\share connects to that host. A file
  // that does not exist tells the two apart: looking first says ENOENT.
  it("refuses a path that leads outside without looking at it", async () => {
    const warn = vi.spyOn(log, "warn").mockImplementation(() => {});
    try {
      pet(roots.meguri, "bad", {
        spritesheetPath: path.join(base, "nowhere", "sheet.png"),
      });
      expect(await ids()).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][2]).toMatch(/outside the pet's folder/);
    } finally {
      warn.mockRestore();
    }
  });

  it.runIf(CAN_SYMLINK)(
    "refuses a pet.json that links out of the pet's folder",
    async () => {
      const outside = path.join(base, "outside.json");
      fs.writeFileSync(outside, JSON.stringify({ displayName: "Outside" }));
      const dir = path.dirname(pet(roots.meguri, "bad"));
      fs.rmSync(path.join(dir, "pet.json"));
      fs.symlinkSync(outside, path.join(dir, "pet.json"));
      expect(await ids()).toEqual([]);
    },
  );

  it.runIf(CAN_SYMLINK)(
    "refuses a sheet that links out of the pet's folder",
    async () => {
      const outside = path.join(base, "outside.webp");
      fs.writeFileSync(outside, "sheet");
      const sheet = pet(roots.meguri, "bad");
      fs.rmSync(sheet);
      fs.symlinkSync(outside, sheet);
      expect(await ids()).toEqual([]);
    },
  );

  it.runIf(CAN_SYMLINK)("accepts a pet folder that is a link", async () => {
    const sheet = pet(path.join(base, "elsewhere"), "robot");
    fs.mkdirSync(roots.meguri, { recursive: true });
    fs.symlinkSync(
      path.dirname(sheet),
      path.join(roots.meguri, "linked"),
      "dir",
    );
    expect(await ids()).toEqual(["meguri:linked"]);
  });

  it("changes the version when the sheet is replaced", async () => {
    const sheet = pet(roots.meguri, "robot");
    const [before] = await listPets(roots);
    fs.writeFileSync(sheet, "another sheet");
    const [after] = await listPets(roots);
    expect(after.version).not.toBe(before.version);
  });
});

describe("findPetSheet", () => {
  it.each(["my cat", "ねこ", "a#b%20c"])(
    "finds the sheet of a folder named %s",
    async (folder) => {
      const sheet = pet(roots.meguri, folder);
      expect(await findPetSheet(roots, `meguri:${folder}`)).toBe(
        fs.realpathSync(sheet),
      );
    },
  );

  it.each([
    "meguri:../codex/cat",
    "meguri:../pets/robot",
    "meguri:.",
    "meguri:",
    "other:robot",
    "robot",
    "codex:robot",
    "meguri:nope",
  ])("finds no sheet for the id %s", async (id) => {
    pet(roots.meguri, "robot");
    pet(roots.codex, "cat");
    expect(await findPetSheet(roots, id)).toBeNull();
  });
});

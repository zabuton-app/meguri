// The path a file handler checks is the path it hands on: the canonical one,
// so a link swapped into the stored path after the check is not followed to
// somewhere that was never checked.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CAN_SYMLINK, linkDirSync } from "../core/__tests__/symlink.js";

vi.mock("electron", () => ({
  app: { getPath: () => os.tmpdir() },
  clipboard: {},
  nativeImage: {},
  shell: {},
}));

const { insertFile, newDb } = await import("../core/__tests__/helpers.js");
const { ensureFileInsideRoot } = await import("../ipc/helpers.js");
const { externalOpenTarget } = await import("../ipc/shell.js");
type Core = import("../core/index.js").Core;

// The path realpathForRootCheck gives: native on macOS, the JS realpath elsewhere.
const realOf = (p: string): string =>
  process.platform === "darwin"
    ? fs.realpathSync.native(p)
    : fs.realpathSync(p);

let root = "";
let core: Core;
let rootId = 0;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-checked-"));
  const created = newDb();
  rootId = created.rootId;
  core = { db: created.db, root } as unknown as Core;
});

afterEach(() => {
  core.db.close();
  fs.rmSync(root, { recursive: true, force: true });
});

function row(relPath: string, kind: "video" | "image" | "audio" = "video") {
  return insertFile(core.db, rootId, { relPath, root, kind });
}

describe("ensureFileInsideRoot", () => {
  it("returns the canonical path it checked", async () => {
    fs.mkdirSync(path.join(root, "real"));
    fs.writeFileSync(path.join(root, "real", "a.mp4"), "x");
    // A directory link, so no symlink privilege is needed (linkDirSync).
    linkDirSync(path.join(root, "real"), path.join(root, "alias"));
    const id = row("alias/a.mp4");
    expect(await ensureFileInsideRoot(core, id)).toBe(
      path.join(realOf(root), "real", "a.mp4"),
    );
  });

  it("refuses a path that leads outside the root", async () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-out-"));
    try {
      fs.writeFileSync(path.join(outside, "a.mp4"), "secret");
      linkDirSync(outside, path.join(root, "escape"));
      const id = row("escape/a.mp4");
      await expect(ensureFileInsideRoot(core, id)).rejects.toThrow(
        "path is outside scan root",
      );
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});

describe("externalOpenTarget", () => {
  it("opens a media file by its canonical path", async () => {
    fs.writeFileSync(path.join(root, "a.mp4"), "x");
    expect(await externalOpenTarget(core, row("a.mp4"))).toBe(
      path.join(realOf(root), "a.mp4"),
    );
  });

  it("refuses a directory, such as an app bundle, under a media name", async () => {
    fs.mkdirSync(path.join(root, "Tool.app"));
    linkDirSync(path.join(root, "Tool.app"), path.join(root, "clip.mp4"));
    await expect(externalOpenTarget(core, row("clip.mp4"))).rejects.toThrow(
      "file not found",
    );
  });

  it.skipIf(!CAN_SYMLINK)(
    "refuses a link to a file that is not of the indexed kind",
    async () => {
      fs.writeFileSync(path.join(root, "run.command"), "#!/bin/sh\n");
      fs.symlinkSync(path.join(root, "run.command"), path.join(root, "a.mp4"));
      await expect(externalOpenTarget(core, row("a.mp4"))).rejects.toThrow(
        "file not found",
      );
      // Another media kind is refused too: the row says video.
      fs.writeFileSync(path.join(root, "b.jpg"), "x");
      fs.symlinkSync(path.join(root, "b.jpg"), path.join(root, "b.mp4"));
      await expect(externalOpenTarget(core, row("b.mp4"))).rejects.toThrow(
        "file not found",
      );
    },
  );
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Core } from "../index.js";
import { openedFileFromArgv, routeOpenedFile } from "../openedFile.js";
import { insertFile, newDb } from "./helpers.js";

let dir: string;
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "meguri-open-")));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function touch(rel: string): string {
  const p = path.join(dir, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, "");
  return p;
}

const EXE = "/opt/Meguri/meguri";

describe("openedFileFromArgv", () => {
  const pick = (args: string[], appArgs = 0) =>
    openedFileFromArgv([EXE, ...args], {
      cwd: dir,
      appArgs,
      urlScheme: "meguri",
    });

  it("takes an absolute path to a file", () => {
    const file = touch("a.mp4");
    expect(pick([file])).toBe(file);
  });

  it("resolves a relative path against the working directory", () => {
    const file = touch("sub/a.mp4");
    expect(pick(["sub/a.mp4"])).toBe(file);
  });

  it("takes a file:// URL", () => {
    const file = touch("with space.mp4");
    expect(pick([pathToFileURL(file).href])).toBe(file);
  });

  it("skips flags, meguri:// URLs and folders", () => {
    const file = touch("a.mp4");
    fs.mkdirSync(path.join(dir, "folder"));
    expect(
      pick([
        "--no-sandbox",
        "-psn_0_1234",
        "meguri://show",
        path.join(dir, "folder"),
        file,
      ]),
    ).toBe(file);
  });

  it("takes the first of several files", () => {
    const first = touch("1.mp4");
    touch("2.mp4");
    expect(pick([first, path.join(dir, "2.mp4")])).toBe(first);
  });

  it("skips what does not exist", () => {
    const file = touch("a.mp4");
    expect(pick([path.join(dir, "missing.mp4"), file])).toBe(file);
    expect(pick(["file://%zz", "missing.mp4"])).toBeNull();
  });

  it("is null without arguments, or with only a folder", () => {
    expect(pick([])).toBeNull();
    expect(pick([dir])).toBeNull();
  });

  it("does not take the app's own path in development", () => {
    const main = touch("out/main/main.js");
    const file = touch("a.mp4");
    expect(pick([main], 1)).toBeNull();
    // Chromium's switches do not count as the app's path.
    expect(pick(["--inspect", main, file], 1)).toBe(file);
  });
});

describe("routeOpenedFile", () => {
  function workspace(rel: string) {
    const root = path.join(dir, rel);
    fs.mkdirSync(root, { recursive: true });
    const { db, rootId } = newDb();
    const core = { db, rootId, root } as unknown as Core;
    return { root, db, rootId, core };
  }

  it("opens an indexed file in the workspace that holds it", async () => {
    const a = workspace("a");
    const b = workspace("b");
    const file = touch("b/sub/clip.mp4");
    const id = insertFile(b.db, b.rootId, {
      relPath: "sub/clip.mp4",
      root: b.root,
    });
    const opened: string[] = [];
    const cores: Record<string, Core> = { a: a.core, b: b.core };
    const target = await routeOpenedFile(
      file,
      [
        { id: "a", path: a.root },
        { id: "b", path: b.root },
      ],
      (wsId) => {
        opened.push(wsId);
        return cores[wsId] ?? null;
      },
    );
    expect(target).toEqual({ workspaceId: "b", fileId: id });
    // A workspace that cannot hold the file is not opened for it.
    expect(opened).toEqual(["b"]);
  });

  it("is null for a file no workspace has indexed", async () => {
    const a = workspace("a");
    const file = touch("a/new.mp4");
    expect(
      await routeOpenedFile(file, [{ id: "a", path: a.root }], () => a.core),
    ).toBeNull();
  });

  it("is null for a file outside every workspace", async () => {
    const a = workspace("a");
    const file = touch("elsewhere/clip.mp4");
    insertFile(a.db, a.rootId, { relPath: "clip.mp4", root: a.root });
    expect(
      await routeOpenedFile(file, [{ id: "a", path: a.root }], () => a.core),
    ).toBeNull();
  });

  it("is null for a file the scan found gone", async () => {
    const a = workspace("a");
    const file = touch("a/clip.mp4");
    const id = insertFile(a.db, a.rootId, {
      relPath: "clip.mp4",
      root: a.root,
    });
    a.db.prepare("UPDATE files SET deleted_at = 1 WHERE id = ?").run(id);
    expect(
      await routeOpenedFile(file, [{ id: "a", path: a.root }], () => a.core),
    ).toBeNull();
  });

  it("finds the file through a symlinked root", async () => {
    const a = workspace("a");
    const link = path.join(dir, "link");
    // A junction on Windows, which needs no privilege; ignored elsewhere.
    fs.symlinkSync(a.root, link, "junction");
    touch("a/clip.mp4");
    const id = insertFile(a.db, a.rootId, {
      relPath: "clip.mp4",
      root: a.root,
    });
    const target = await routeOpenedFile(
      path.join(link, "clip.mp4"),
      [{ id: "a", path: link }],
      () => a.core,
    );
    expect(target).toEqual({ workspaceId: "a", fileId: id });
  });

  it("skips a workspace that cannot be opened", async () => {
    const a = workspace("a");
    const file = touch("a/clip.mp4");
    expect(
      await routeOpenedFile(file, [{ id: "a", path: a.root }], () => null),
    ).toBeNull();
  });
});

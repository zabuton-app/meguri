// Which paths a workspace's excluded folders cover (#1100). Paths are as the
// scan gives them: relative to the workspace root and "/"-separated.
import { describe, expect, it } from "vitest";
import { inExcludedFolder } from "../../../shared/scanExclusions.js";

const file = (folders: string[], path: string) =>
  inExcludedFolder(new Set(folders), path, false);
const folder = (folders: string[], path: string) =>
  inExcludedFolder(new Set(folders), path, true);

describe("inExcludedFolder", () => {
  it("covers the folder itself and everything below it", () => {
    expect(folder(["work"], "work")).toBe(true);
    expect(file(["work"], "work/a.mp4")).toBe(true);
    expect(file(["work"], "work/deep/er/a.mp4")).toBe(true);
  });

  it("leaves out a name that only starts the same", () => {
    expect(file(["work"], "workshop/a.mp4")).toBe(false);
    expect(folder(["work"], "workshop")).toBe(false);
  });

  it("leaves out a folder of the same name elsewhere", () => {
    expect(file(["work"], "other/work/a.mp4")).toBe(false);
  });

  it("leaves out a file with the name of the folder", () => {
    expect(file(["work"], "work")).toBe(false);
  });

  it("covers a nested folder but not the one above it", () => {
    expect(file(["work/private"], "work/private/a.mp4")).toBe(true);
    expect(file(["work/private"], "work/a.mp4")).toBe(false);
  });

  it("covers a path in any of several folders", () => {
    const folders = ["work", "music/live"];
    expect(file(folders, "work/a.mp4")).toBe(true);
    expect(file(folders, "music/live/a.flac")).toBe(true);
    expect(file(folders, "music/a.flac")).toBe(false);
  });

  it("covers nothing when no folder is excluded", () => {
    expect(folder([], "work")).toBe(false);
    expect(file([], "work/a.mp4")).toBe(false);
  });
});

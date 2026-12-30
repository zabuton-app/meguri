import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadPetSheet,
  petSheetUrl,
  sheetAnimation,
  sheetRows,
} from "../petSheet";
import { PET_ANIMATIONS, PET_STATES } from "../petSprites";

const run = (last: number, ms: number, lastMs: number) => ({
  cols: Array.from({ length: last + 1 }, (_, i) => i),
  ms: [...Array.from({ length: last }, () => ms), lastMs],
});

describe("sheetAnimation", () => {
  // Rows, frame counts and times as Codex plays them (its hatch-pet skill,
  // references/animation-rows.md).
  const idle = {
    cols: [0, 1, 2, 3, 4, 5],
    ms: [280, 110, 110, 140, 140, 320],
  };
  const jump = { cols: [2], ms: [140] };
  it.each([
    { state: "idle", dir: 1, row: 0, ...idle, loop: true },
    { state: "walk", dir: 1, row: 1, ...run(7, 120, 220), loop: true },
    { state: "walk", dir: -1, row: 2, ...run(7, 120, 220), loop: true },
    { state: "sleep", dir: 1, row: 0, cols: [0], ms: [280], loop: true },
    { state: "held", dir: 1, row: 4, ...jump, loop: true },
    { state: "fall", dir: 1, row: 4, ...jump, loop: true },
    {
      state: "land",
      dir: 1,
      row: 4,
      cols: [3, 4],
      ms: [140, 280],
      loop: false,
    },
    { state: "hop", dir: 1, row: 4, ...run(4, 140, 280), loop: false },
    { state: "yum", dir: 1, row: 4, ...run(4, 140, 280), loop: false },
    { state: "mouthOpen", dir: 1, row: 6, ...run(5, 150, 260), loop: true },
    { state: "beg", dir: 1, row: 3, ...run(3, 140, 280), loop: true },
    { state: "munch", dir: 1, row: 7, ...run(5, 120, 220), loop: false },
    { state: "work", dir: 1, row: 7, ...run(5, 120, 220), loop: true },
    { state: "headShake", dir: 1, row: 5, ...run(7, 140, 240), loop: false },
    { state: "cheer", dir: 1, row: 3, ...run(3, 140, 280), loop: false },
    { state: "lookAround", dir: 1, row: 8, ...run(5, 150, 280), loop: false },
    { state: "fold", dir: 1, row: 3, ...run(3, 140, 280), loop: false },
  ] as const)(
    "plays $state (dir $dir)",
    ({ state, dir, row, cols, ms, loop }) => {
      expect(sheetAnimation(state, dir)).toEqual({
        row,
        cols,
        durations: ms,
        loop,
      });
    },
  );

  it("loops the states the zabuton loops, and no others", () => {
    for (const state of PET_STATES) {
      expect(sheetAnimation(state, 1).loop, state).toBe(
        PET_ANIMATIONS[state].loop,
      );
    }
  });
});

describe("sheetRows", () => {
  it.each([
    [1536, 1872, 9],
    [1536, 2288, 11],
    [1536, 2080, null],
    [768, 936, null],
    [0, 0, null],
  ])("reads %i×%i as %s rows", (width, height, rows) => {
    expect(sheetRows(width, height)).toBe(rows);
  });
});

describe("petSheetUrl", () => {
  it("encodes the id and carries the version", () => {
    expect(
      petSheetUrl("http://127.0.0.1:1", {
        id: 'meguri:a#b"c',
        source: "meguri",
        name: "a",
        version: "1-2",
      }),
    ).toBe("http://127.0.0.1:1/pets/meguri%3Aa%23b%22c/spritesheet?v=1-2");
  });
});

describe("loadPetSheet", () => {
  const decode = vi.fn(() => Promise.resolve());
  const stubImage = (width: number, height: number, loads = true) =>
    vi.stubGlobal(
      "Image",
      class {
        naturalWidth = width;
        naturalHeight = height;
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        decode = decode;
        set src(_url: string) {
          queueMicrotask(() => (loads ? this.onload?.() : this.onerror?.()));
        }
      },
    );
  beforeEach(() => decode.mockClear());
  afterEach(() => vi.unstubAllGlobals());

  it("gives the rows of a sheet once it is decoded", async () => {
    stubImage(1536, 2288);
    await expect(loadPetSheet("u")).resolves.toBe(11);
    expect(decode).toHaveBeenCalledTimes(1);
  });

  // Decoded, a huge image takes gigabytes however small its file is.
  it("refuses another size without decoding it", async () => {
    stubImage(15360, 18720);
    await expect(loadPetSheet("u")).rejects.toThrow("not a pet sheet");
    expect(decode).not.toHaveBeenCalled();
  });

  it("rejects when the image does not load", async () => {
    stubImage(0, 0, false);
    await expect(loadPetSheet("u")).rejects.toThrow("did not load");
  });
});

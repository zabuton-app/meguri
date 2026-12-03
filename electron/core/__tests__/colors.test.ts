// A picture's main colors (#697): how a pixel is named, what a picture's
// histogram stores, and reading a real thumbnail with ffmpeg.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { colorOfPixel, colorsOfPixels, readThumbColors } from "../colors.js";
import { FFMPEG } from "../ffmpeg-paths.js";

/** `n` pixels of one RGB color. */
function fill(n: number, rgb: [number, number, number]): number[] {
  return Array.from({ length: n }, () => rgb).flat();
}

describe("colorOfPixel", () => {
  it("names each hue", () => {
    expect(colorOfPixel(220, 30, 30)).toBe("red");
    expect(colorOfPixel(240, 140, 20)).toBe("orange");
    expect(colorOfPixel(240, 220, 30)).toBe("yellow");
    expect(colorOfPixel(40, 180, 60)).toBe("green");
    expect(colorOfPixel(30, 200, 210)).toBe("cyan");
    expect(colorOfPixel(30, 80, 220)).toBe("blue");
    expect(colorOfPixel(130, 40, 200)).toBe("purple");
    expect(colorOfPixel(230, 60, 170)).toBe("pink");
  });

  it("reads a dark orange as brown and a pale red as pink", () => {
    expect(colorOfPixel(120, 70, 30)).toBe("brown");
    expect(colorOfPixel(250, 170, 170)).toBe("pink");
  });

  it("names white and black, and leaves a mid gray unnamed", () => {
    expect(colorOfPixel(250, 250, 248)).toBe("white");
    expect(colorOfPixel(10, 10, 12)).toBe("black");
    // A dark blue is still black.
    expect(colorOfPixel(10, 10, 40)).toBe("black");
    expect(colorOfPixel(128, 128, 128)).toBe("neutral");
  });
});

describe("colorsOfPixels", () => {
  it("lists up to three colors on a tenth of the picture, most first", () => {
    const rgb = Uint8Array.from([
      ...fill(50, [30, 80, 220]), // blue
      ...fill(25, [250, 250, 250]), // white
      ...fill(12, [40, 180, 60]), // green
      ...fill(11, [220, 30, 30]), // red
      ...fill(2, [240, 220, 30]), // yellow, too little
    ]);
    expect(colorsOfPixels(rgb)).toBe("blue white green");
  });

  it("adds gray to a monochrome picture, despite a few colored pixels", () => {
    const rgb = Uint8Array.from([
      ...fill(60, [240, 240, 240]),
      ...fill(30, [20, 20, 20]),
      ...fill(9, [128, 128, 128]),
      ...fill(1, [220, 30, 30]),
    ]);
    expect(colorsOfPixels(rgb)).toBe("white black gray");
  });

  it("stores nothing when no color stands out, and gray for a mid gray", () => {
    const rainbow = Uint8Array.from(
      [
        [220, 30, 30],
        [240, 140, 20],
        [240, 220, 30],
        [40, 180, 60],
        [30, 200, 210],
        [30, 80, 220],
        [130, 40, 200],
        [230, 60, 170],
        [120, 70, 30],
        [128, 128, 128],
        [128, 128, 128],
        [128, 128, 128],
      ].flatMap((c) => fill(1, c as [number, number, number])),
    );
    expect(colorsOfPixels(rainbow)).toBe("");
    expect(colorsOfPixels(Uint8Array.from(fill(4, [128, 128, 128])))).toBe(
      "gray",
    );
  });
});

describe("readThumbColors", () => {
  let dir: string;
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-colors-"));
  });
  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** A WebP thumbnail, as the scan writes, from an ffmpeg lavfi source. */
  function thumb(name: string, source: string): string {
    const dest = path.join(dir, name);
    execFileSync(FFMPEG, [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      source,
      "-frames:v",
      "1",
      "-c:v",
      "libwebp",
      dest,
    ]);
    return dest;
  }

  it("reads a thumbnail's main colors", async () => {
    expect(
      await readThumbColors(thumb("blue.webp", "color=c=0x1e50dc:s=64x48")),
    ).toBe("blue");
    // The top half red, the bottom half white.
    const split = thumb(
      "split.webp",
      "color=c=white:s=64x64,drawbox=x=0:y=0:w=64:h=32:color=0xdc1e1e:t=fill",
    );
    expect(await readThumbColors(split)).toBe("red white");
  });

  it("finds a black-and-white thumbnail monochrome", async () => {
    const bw = thumb(
      "bw.webp",
      "color=c=black:s=64x64,drawbox=x=0:y=0:w=32:h=64:color=white:t=fill",
    );
    expect((await readThumbColors(bw))?.split(" ")).toEqual(
      expect.arrayContaining(["white", "black", "gray"]),
    );
  });

  it("returns null for a thumbnail it cannot read", async () => {
    const broken = path.join(dir, "broken.webp");
    fs.writeFileSync(broken, "not a picture");
    expect(await readThumbColors(broken)).toBeNull();
    expect(await readThumbColors(path.join(dir, "missing.webp"))).toBeNull();
  });
});

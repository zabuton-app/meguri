import { describe, expect, it } from "vitest";
import { drawBadge } from "../trayBadge.js";

// BGRA, as nativeImage.toBitmap() gives it.
function solid(size: number): Buffer {
  const b = Buffer.alloc(size * size * 4);
  for (let i = 0; i < b.length; i += 4) {
    b[i] = 10; // B
    b[i + 1] = 20; // G
    b[i + 2] = 30; // R
    b[i + 3] = 255; // A
  }
  return b;
}
const px = (b: Buffer, size: number, x: number, y: number) => {
  const i = (y * size + x) * 4;
  return [b[i + 2], b[i + 1], b[i], b[i + 3]]; // RGBA
};

describe("drawBadge", () => {
  it.each([16, 32, 64])(
    "paints a green dot at the bottom-right at %ipx",
    (size) => {
      const out = drawBadge(solid(size), size, size);
      const d = Math.round(size * 0.4);
      const c = size - d / 2;
      // The dot's center is green and opaque.
      expect(px(out, size, Math.floor(c), Math.floor(c))).toEqual([
        0x22, 0xc5, 0x5e, 255,
      ]);
      // The top-left is the icon as it was.
      expect(px(out, size, 0, 0)).toEqual([30, 20, 10, 255]);
    },
  );

  it("cuts a transparent ring around the dot", () => {
    const size = 32;
    const out = drawBadge(solid(size), size, size);
    const d = Math.round(size * 0.4);
    const c = size - d / 2;
    // Just outside the dot's edge, toward the icon's center.
    const ringX = Math.floor(c - d / 2 - 1);
    expect(px(out, size, ringX, Math.floor(c))[3]).toBe(0);
  });

  it("returns a new buffer and leaves the input alone", () => {
    const input = solid(32);
    const copy = Buffer.from(input);
    drawBadge(input, 32, 32);
    expect(input.equals(copy)).toBe(true);
  });
});

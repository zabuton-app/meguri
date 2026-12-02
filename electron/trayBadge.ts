// The tray icon's "remote access is on" badge: a green dot in the bottom-right
// corner, the way chat apps mark their tray icon, with a transparent ring cut
// around it so it stands apart from the logo. Drawn on the picked logo's tray
// bitmap at run time, so every logo variant gets it with no extra artwork.
import { nativeImage, type NativeImage } from "electron";

// Green: "on and running", where red would read as an alert.
const GREEN = { r: 0x22, g: 0xc5, b: 0x5e };

/** BGRA pixels in, a new BGRA buffer with the badge out. */
export function drawBadge(bgra: Buffer, width: number, height: number): Buffer {
  const out = Buffer.from(bgra);
  const size = Math.min(width, height);
  const d = Math.round(size * 0.4);
  const r = d / 2;
  const ring = size <= 16 ? 1 : 2;
  const cx = width - r;
  const cy = height - r;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (dist > r + ring) continue;
      const i = (y * width + x) * 4;
      if (dist <= r) {
        out[i] = GREEN.b;
        out[i + 1] = GREEN.g;
        out[i + 2] = GREEN.r;
        out[i + 3] = 255;
      } else {
        out[i] = 0;
        out[i + 1] = 0;
        out[i + 2] = 0;
        out[i + 3] = 0;
      }
    }
  }
  return out;
}

export function withBadge(img: NativeImage): NativeImage {
  const { width, height } = img.getSize();
  return nativeImage.createFromBitmap(
    drawBadge(img.toBitmap(), width, height),
    { width, height },
  );
}

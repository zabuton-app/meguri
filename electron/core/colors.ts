// A picture's main colors (#697), for `color:` in the search box: read from
// its thumbnail, scaled down by ffmpeg to a few hundred pixels, each pixel
// counted under one of the named colors (a coarse histogram). The thumbnail
// rather than the file: it is already decoded once, small, and for a video it
// is the frame the list shows.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  MONOCHROME_COLOR,
  NAMED_COLORS,
  type NamedColor,
} from "../../shared/colorSearch.js";
import { FFMPEG } from "./ffmpeg-paths.js";
import log from "./logger.js";

const execFileAsync = promisify(execFile);

/** The thumbnail is read at SAMPLE x SAMPLE pixels. */
const SAMPLE = 32;
/** A color is a main color from this share of the pixels. */
const MIN_SHARE = 0.1;
/** At most this many main colors. */
const MAX_COLORS = 3;
/** A picture is monochrome below this share of colored pixels: a few stray
 *  ones (a JPEG's chroma noise, a colored logo in a corner) do not count. */
const MONOCHROME_MAX_SHARE = 0.02;

/** A neutral pixel that is neither white nor black. Counted only towards
 *  monochrome, never named: `color:gray` means the whole picture. */
type Bin = NamedColor | "neutral";

/** Which color a pixel (0–255 per channel) is counted under. */
export function colorOfPixel(r: number, g: number, b: number): Bin {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  const chroma = max - min;
  if (max < 0.2) return "black";
  // Little color for how bright it is: a white, a black or a gray.
  if (chroma < 0.1 || chroma / max < 0.2) {
    if (max > 0.8) return "white";
    if (max < 0.3) return "black";
    return "neutral";
  }
  const hue = hueOf(r, g, b);
  if (hue < 15 || hue >= 345) {
    // A pale red reads as pink.
    return max > 0.8 && chroma / max < 0.5 ? "pink" : "red";
  }
  // A dark orange reads as brown.
  if (hue < 45) return max < 0.6 ? "brown" : "orange";
  if (hue < 70) return "yellow";
  if (hue < 165) return "green";
  if (hue < 200) return "cyan";
  if (hue < 260) return "blue";
  if (hue < 295) return "purple";
  return "pink";
}

/** The hue, 0–360 degrees, of a pixel that has some color. */
function hueOf(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const chroma = max - Math.min(r, g, b);
  let h: number;
  if (max === r) h = ((g - b) / chroma) % 6;
  else if (max === g) h = (b - r) / chroma + 2;
  else h = (r - g) / chroma + 4;
  return (h * 60 + 360) % 360;
}

/**
 * What `files.colors` stores for these pixels (RGB, 3 bytes each): up to
 * three named colors, most pixels first, each on at least a tenth of the
 * picture, then `gray` when it is monochrome, separated by spaces. Empty when
 * no color covers a tenth.
 */
export function colorsOfPixels(rgb: Uint8Array): string {
  const counts = new Map<Bin, number>();
  const pixels = Math.floor(rgb.length / 3);
  for (let i = 0; i < pixels * 3; i += 3) {
    const bin = colorOfPixel(rgb[i], rgb[i + 1], rgb[i + 2]);
    counts.set(bin, (counts.get(bin) ?? 0) + 1);
  }
  if (pixels === 0) return "";
  const share = (bin: Bin) => (counts.get(bin) ?? 0) / pixels;
  // Stable, so a tie keeps NAMED_COLORS' order.
  const main: string[] = [...NAMED_COLORS]
    .filter((c) => share(c) >= MIN_SHARE)
    .sort((a, b) => share(b) - share(a))
    .slice(0, MAX_COLORS);
  const colored = 1 - share("white") - share("black") - share("neutral");
  if (colored < MONOCHROME_MAX_SHARE) main.push(MONOCHROME_COLOR);
  return main.join(" ");
}

/**
 * The main colors of a thumbnail (see colorsOfPixels), or null when it could
 * not be read, so that a later scan tries again.
 */
export async function readThumbColors(
  thumbPath: string,
  signal?: AbortSignal,
): Promise<string | null> {
  const args = [
    "-v",
    "error",
    "-i",
    thumbPath,
    "-vf",
    `scale=${SAMPLE}:${SAMPLE}:flags=area`,
    "-frames:v",
    "1",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgb24",
    "pipe:1",
  ];
  try {
    const { stdout } = await execFileAsync(FFMPEG, args, {
      encoding: "buffer",
      timeout: 30000,
      signal,
    });
    if (stdout.length !== SAMPLE * SAMPLE * 3) return null;
    return colorsOfPixels(stdout);
  } catch (err) {
    if (!signal?.aborted) log.warn("reading a thumbnail's colors failed:", err);
    return null;
  }
}

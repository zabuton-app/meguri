// A contact sheet (#699): frames taken across a video, laid out in a grid on
// one image under a header with the file's name, duration and resolution. The
// frames come from the media server's `frame` route and the text is drawn on
// the same canvas, in the app's own font, so FFmpeg never has to draw text.
import { fmtTime } from "./utils";

/** Grid sizes the user can pick: 3×3, 4×4 or 5×5 frames. */
export const CONTACT_SHEET_GRIDS = [3, 4, 5] as const;
export type ContactSheetGrid = (typeof CONTACT_SHEET_GRIDS)[number];
export const DEFAULT_CONTACT_SHEET_GRID: ContactSheetGrid = 4;

/** Width of the exported image in pixels. */
export const CONTACT_SHEET_WIDTH = 1920;
const PAD = 24;
const GAP = 8;
const HEADER_H = 88;
const TITLE_PX = 32;
const INFO_PX = 22;
const TIME_PX = 20;
const JPEG_QUALITY = 0.9;
// Fixed colors, not the theme's: the image is shared outside the app.
const BG = "#111111";
const CELL_BG = "#000000";
const TITLE_FG = "#f2f2f2";
const INFO_FG = "#a6a6a6";
const TIME_BG = "rgba(0, 0, 0, 0.6)";

/**
 * Times of `count` frames spread evenly over `duration`, each at the middle of
 * its slice, so the first and last start a little inside each end (no black
 * first frame, no frame past the end). Millisecond precision: a short video
 * would repeat frames if they were floored to whole seconds.
 */
export function contactSheetTimes(duration: number, count: number): number[] {
  return Array.from(
    { length: count },
    (_, i) => Math.round(((duration * (i + 0.5)) / count) * 1000) / 1000,
  );
}

export interface ContactSheetLayout {
  width: number;
  height: number;
  cellW: number;
  cellH: number;
  /** Top-left corner of the frame cell at `index` (row-major). */
  cell: (index: number) => { x: number; y: number };
}

/** Layout of a `grid`×`grid` sheet of frames with `aspect` (width / height). */
export function contactSheetLayout(
  grid: number,
  aspect: number,
): ContactSheetLayout {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
  const cellW = Math.floor(
    (CONTACT_SHEET_WIDTH - 2 * PAD - (grid - 1) * GAP) / grid,
  );
  const cellH = Math.round(cellW / a);
  const top = PAD + HEADER_H;
  return {
    width: CONTACT_SHEET_WIDTH,
    height: top + grid * cellH + (grid - 1) * GAP + PAD,
    cellW,
    cellH,
    cell: (index) => ({
      x: PAD + (index % grid) * (cellW + GAP),
      y: top + Math.floor(index / grid) * (cellH + GAP),
    }),
  };
}

/**
 * Loads the frames one at a time, reporting each one done. One at a time
 * because every frame is an FFmpeg run on the media server, which shares its
 * decode slots with the scan. A frame that fails to load is null (its cell
 * stays empty) rather than failing the whole sheet.
 */
export async function loadContactSheetFrames(
  urls: string[],
  signal: AbortSignal,
  onProgress: (done: number) => void,
): Promise<(ImageBitmap | null)[]> {
  const frames: (ImageBitmap | null)[] = [];
  try {
    for (const url of urls) {
      signal.throwIfAborted();
      frames.push(await loadFrame(url, signal));
      onProgress(frames.length);
    }
    signal.throwIfAborted();
  } catch (e) {
    for (const f of frames) f?.close();
    throw e;
  }
  return frames;
}

async function loadFrame(
  url: string,
  signal: AbortSignal,
): Promise<ImageBitmap | null> {
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    return await createImageBitmap(await res.blob());
  } catch (e) {
    if (signal.aborted) throw e;
    console.error("contact sheet frame failed:", url, e);
    return null;
  }
}

export interface ContactSheetText {
  title: string;
  /** Duration and resolution, on the line under the title. */
  info: string;
  /** Each frame's time, drawn on it; null draws no times. */
  times: number[] | null;
  /** CSS font-family the text is drawn in. */
  font: string;
}

/** Draws the sheet and encodes it as a JPEG. */
export async function drawContactSheet(
  frames: (ImageBitmap | null)[],
  grid: number,
  text: ContactSheetText,
): Promise<Uint8Array<ArrayBuffer>> {
  const first = frames.find((f) => f !== null);
  if (!first) throw new Error("no frame could be loaded");
  // The frames' own aspect, not the file's width and height: FFmpeg applies
  // the rotation those leave out.
  const layout = contactSheetLayout(grid, first.width / first.height);
  const canvas = document.createElement("canvas");
  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2d context unavailable");

  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, layout.width, layout.height);
  ctx.textBaseline = "top";
  const textW = layout.width - 2 * PAD;
  ctx.fillStyle = TITLE_FG;
  ctx.font = `600 ${TITLE_PX}px ${text.font}`;
  ctx.fillText(text.title, PAD, PAD, textW);
  ctx.fillStyle = INFO_FG;
  ctx.font = `${INFO_PX}px ${text.font}`;
  ctx.fillText(text.info, PAD, PAD + TITLE_PX + 12, textW);

  ctx.font = `${TIME_PX}px ${text.font}`;
  ctx.textBaseline = "alphabetic";
  frames.forEach((frame, i) => {
    const { x, y } = layout.cell(i);
    ctx.fillStyle = CELL_BG;
    ctx.fillRect(x, y, layout.cellW, layout.cellH);
    if (frame) {
      // Fit inside the cell: a frame of another aspect is letterboxed.
      const scale = Math.min(
        layout.cellW / frame.width,
        layout.cellH / frame.height,
      );
      const w = frame.width * scale;
      const h = frame.height * scale;
      ctx.drawImage(
        frame,
        x + (layout.cellW - w) / 2,
        y + (layout.cellH - h) / 2,
        w,
        h,
      );
    }
    const sec = text.times?.[i];
    if (sec === undefined) return;
    const label = fmtTime(sec);
    const labelW = ctx.measureText(label).width + 12;
    const labelH = TIME_PX + 8;
    const lx = x + layout.cellW - labelW - 6;
    const ly = y + layout.cellH - labelH - 6;
    ctx.fillStyle = TIME_BG;
    ctx.fillRect(lx, ly, labelW, labelH);
    ctx.fillStyle = TITLE_FG;
    ctx.fillText(label, lx + 6, ly + labelH - 7);
  });

  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("jpeg encode failed"))),
      "image/jpeg",
      JPEG_QUALITY,
    ),
  );
  return new Uint8Array(await blob.arrayBuffer());
}

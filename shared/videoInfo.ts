// What a video's stored ffprobe output says about its picture (#709): the
// frame rates, bit depth, color transfer and primaries, and the start
// timecode. Shared so that the derived tags (electron/core/videoMetaTags.ts)
// and the detail view read a file the same way.
//
// Pure: a value that cannot be read is null, never a guess.

interface ProbeStream {
  codec_type?: string;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  pix_fmt?: string;
  bits_per_raw_sample?: string;
  color_transfer?: string;
  color_primaries?: string;
  disposition?: { attached_pic?: number };
  tags?: Record<string, unknown>;
}

interface Probe {
  streams?: ProbeStream[];
  format?: { tags?: Record<string, unknown> };
}

export interface VideoInfo {
  /** `avg_frame_rate`: frames over the stream's duration. */
  avgFps: number | null;
  /** `r_frame_rate`: the rate ffprobe guesses the timestamps are spaced by. */
  rFps: number | null;
  /** Bits per sample: `bits_per_raw_sample`, else what `pix_fmt` implies. */
  bits: number | null;
  /** ffprobe's `color_transfer` (`bt709`, `arib-std-b67`, `smpte2084`). */
  transfer: string | null;
  /** ffprobe's `color_primaries` (`bt709`, `bt2020`). */
  primaries: string | null;
  /** The start timecode a camera wrote (`01:02:03:04`, `;` when drop-frame). */
  timecode: string | null;
}

/** A rational such as `30000/1001`, or null when it is not a positive one. */
function rate(s: string | undefined): number | null {
  if (typeof s !== "string") return null;
  const m = /^(\d+)(?:\/(\d+))?$/.exec(s.trim());
  if (!m) return null;
  const n = Number(m[1]);
  const d = Number(m[2] ?? "1");
  return n > 0 && d > 0 ? n / d : null;
}

/** A depth in the range video uses; anything else is no depth. */
const depth = (n: number): number | null =>
  Number.isInteger(n) && n >= 8 && n <= 16 ? n : null;

/**
 * The bit depth a planar YUV, GBR or gray pixel format names: `yuv420p10le`
 * is 10, `p010le` is 10, and the formats without a number are 8. Packed RGB
 * (`rgb48le`) names its whole pixel, not a sample, so it gives nothing.
 */
function pixFmtBits(pixFmt: string | undefined): number | null {
  if (typeof pixFmt !== "string") return null;
  const deep = /^(?:yuva?j?\d{3}p|gbra?p|gray|p0)(\d{1,2})(?:le|be)$/.exec(
    pixFmt,
  );
  if (deep) return depth(Number(deep[1]));
  return /^(?:yuva?j?\d{3}p|gbra?p|gray|nv12|nv21|nv16)$/.test(pixFmt)
    ? 8
    : null;
}

const text = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : null;

/** ffprobe's word for "not recorded" is no value. */
const colorName = (v: unknown): string | null => {
  const s = text(v);
  return s === null || s === "unknown" || s === "unspecified" ? null : s;
};

const TIMECODE = /^\d{2}:\d{2}:\d{2}[:;.]\d{2,3}$/;

/**
 * The start timecode: the container's, then any stream's. A MOV keeps it on
 * a data (`tmcd`) stream, an MXF on the container.
 */
function timecodeOf(probe: Probe): string | null {
  for (const tags of [
    probe.format?.tags,
    ...(probe.streams ?? []).map((s) => s.tags),
  ]) {
    if (!tags || typeof tags !== "object") continue;
    for (const [name, value] of Object.entries(tags)) {
      const tc = name.toLowerCase() === "timecode" ? text(value) : null;
      if (tc !== null && TIMECODE.test(tc)) return tc;
    }
  }
  return null;
}

/** What a video's probe output says, or null when it holds no picture stream. */
export function videoInfo(raw: unknown): VideoInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const probe = raw as Probe;
  if (!Array.isArray(probe.streams)) return null;
  // As media.ts picks it: an embedded cover picture describes the artwork.
  const stream = probe.streams.find(
    (s) => s?.codec_type === "video" && s.disposition?.attached_pic !== 1,
  );
  if (!stream) return null;
  const rawBits = Number(stream.bits_per_raw_sample);
  return {
    avgFps: rate(stream.avg_frame_rate),
    rFps: rate(stream.r_frame_rate),
    bits: depth(rawBits) ?? pixFmtBits(stream.pix_fmt),
    transfer: colorName(stream.color_transfer),
    primaries: colorName(stream.color_primaries),
    timecode: timecodeOf(probe),
  };
}

/**
 * Whether the frame rate looks variable: the two rates ffprobe reports
 * disagree. A heuristic (#709), read from the stored output rather than the
 * packet timestamps, which would mean reading the file again. The tolerance
 * only absorbs how a rate is written (`2997/100` against `30000/1001`).
 */
export function isVariableFrameRate(info: VideoInfo): boolean {
  const { avgFps, rFps } = info;
  if (avgFps === null || rFps === null) return false;
  return Math.abs(avgFps - rFps) / rFps > 0.001;
}

/** The HDR curve a transfer names, or null for any other (SDR) one. */
export function gammaClass(transfer: string): "hlg" | "pq" | null {
  if (transfer === "arib-std-b67") return "hlg";
  if (transfer === "smpte2084") return "pq";
  return null;
}

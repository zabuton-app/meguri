// Derived tags for a video's picture (#709), for the properties that matter
// when editing footage: the frame rate (from `files.fps`), and from the
// ffprobe output stored in `files.meta`, as shared/videoInfo.ts reads it,
// whether the rate looks variable, the bit depth and an HDR transfer curve.
// No file is read again.
//
// Pure, like autoMetaTagsFor: a value that cannot be read gives no tag, never
// a guessed one.
import {
  gammaClass,
  isVariableFrameRate,
  videoInfo,
} from "../../shared/videoInfo.js";
import type { DerivedTag } from "./autoMetaTags.js";

export function videoMetaTagsFor(
  raw: unknown,
  fps: number | null,
): DerivedTag[] {
  const out: DerivedTag[] = [];
  // Rounded, so 29.97 is fps:30 and 23.976 is fps:24; the detail view keeps
  // the exact rate.
  if (fps != null && Number.isFinite(fps) && Math.round(fps) >= 1)
    out.push({ namespace: "fps", name: String(Math.round(fps)) });
  const info = videoInfo(raw);
  if (!info) return out;
  if (isVariableFrameRate(info)) out.push({ namespace: "vfr", name: "yes" });
  if (info.bits !== null)
    out.push({ namespace: "bit", name: String(info.bits) });
  const gamma = info.transfer === null ? null : gammaClass(info.transfer);
  if (gamma) out.push({ namespace: "gamma", name: gamma });
  return out;
}

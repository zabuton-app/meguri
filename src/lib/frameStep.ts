// Frame-by-frame stepping in the video player (#698).

/** The frame rate assumed for a file whose rate the scan did not record. */
export const FALLBACK_FPS = 30;

/** The length of one frame in seconds. */
export function frameSeconds(fps: number | null | undefined): number {
  return 1 / (fps != null && fps > 0 ? fps : FALLBACK_FPS);
}

/**
 * The frame step a press is, if any: "," back, "." forward, as in many
 * players. Matched by the character typed, like the speed keys ("<" and ">"
 * are Shift+, and Shift+. on US and JIS layouts, and type other characters).
 */
export function frameKeyStep(e: KeyboardEvent): 1 | -1 | null {
  if (e.key === ".") return 1;
  if (e.key === ",") return -1;
  return null;
}

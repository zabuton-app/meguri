// The video player's A–B loop (#698): one key marks A, the next press marks
// B, the third clears. Positions are seconds in the file, not in a stream
// re-served from `?t=`. Kept only while the file is open.

export interface AbLoop {
  a: number;
  /** Null while only A is marked. */
  b: number | null;
}

/**
 * The loop after the A–B key is pressed at `at`. B before A swaps the two, so
 * the loop always runs forward; B on A itself is ignored, as a loop with no
 * length would seek back on every position report.
 */
export function nextAbLoop(loop: AbLoop | null, at: number): AbLoop | null {
  if (!loop) return { a: at, b: null };
  if (loop.b != null) return null;
  if (at === loop.a) return loop;
  return { a: Math.min(loop.a, at), b: Math.max(loop.a, at) };
}

/** Whether playback at `at` has run past B and goes back to A. */
export function pastLoopEnd(loop: AbLoop | null, at: number): boolean {
  return loop?.b != null && at >= loop.b;
}

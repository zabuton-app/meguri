// Taps on the video: a double tap on the left or right third steps back or
// forward, like phone video apps, and a tap between them toggles play. A single
// tap on a side does nothing, so a double tap that misses does not pause the
// video. While a skip still shows, every tap on a side skips at once.
import { useCallback, useRef } from "react";
import type { MouseEvent } from "react";

export const DOUBLE_TAP_MS = 300;
const SIDE_STEP = 10;
/** The part of the width each side takes; while skipping, enough for all of
 *  what PressHint shows there. */
const SIDE = 1 / 3;
const SIDE_SKIPPING = 2 / 5;

type Side = "back" | "forward";

export function useSideTaps({
  toggle,
  seekBy,
  canSeek,
  skipping,
}: {
  toggle: () => void;
  seekBy: (delta: number) => void;
  /** False leaves no sides: every tap toggles play. */
  canSeek: boolean;
  /** A skip is still shown (usePressHint). */
  skipping: boolean;
}) {
  const last = useRef<{ side: Side; at: number } | null>(null);

  return useCallback(
    (e: MouseEvent<HTMLElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const width = rect.width * (skipping ? SIDE_SKIPPING : SIDE);
      const side: Side | null = !canSeek
        ? null
        : x < width
          ? "back"
          : x > rect.width - width
            ? "forward"
            : null;
      const first = last.current;
      last.current = null;
      if (!side) {
        toggle();
        return;
      }
      const now = Date.now();
      const second = first?.side === side && now - first.at <= DOUBLE_TAP_MS;
      if (skipping || second) seekBy(side === "back" ? -SIDE_STEP : SIDE_STEP);
      else last.current = { side, at: now };
    },
    [canSeek, seekBy, skipping, toggle],
  );
}

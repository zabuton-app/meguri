// Taps on the video: a double tap on the left or right third steps back or
// forward, like phone video apps; any other tap toggles play. A tap on a side
// has to wait out the double-tap window before it toggles, or the first tap
// of a double tap would pause the video.
import { useCallback, useEffect, useRef, useState } from "react";
import type { MouseEvent } from "react";

export const DOUBLE_TAP_MS = 300;
export const SIDE_STEP = 10;
/** How long the "+10" / "-10" hint stays on the video. */
const HINT_MS = 600;

type Side = "back" | "forward";

export function useSideTaps({
  toggle,
  seekBy,
  canSeek,
}: {
  toggle: () => void;
  seekBy: (delta: number) => void;
  canSeek: boolean;
}) {
  const pending = useRef<{ side: Side; timer: number } | null>(null);
  const [hint, setHint] = useState<{ side: Side; key: number } | null>(null);

  useEffect(
    () => () => {
      if (pending.current) window.clearTimeout(pending.current.timer);
    },
    [],
  );
  useEffect(() => {
    if (!hint) return;
    const timer = window.setTimeout(() => setHint(null), HINT_MS);
    return () => window.clearTimeout(timer);
  }, [hint]);

  const onClick = useCallback(
    (e: MouseEvent<HTMLElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const side: Side | null = !canSeek
        ? null
        : x < rect.width / 3
          ? "back"
          : x > (rect.width * 2) / 3
            ? "forward"
            : null;
      const first = pending.current;
      if (!side) {
        // Only the latest tap counts: a side tap still waiting is dropped.
        if (first) window.clearTimeout(first.timer);
        pending.current = null;
        toggle();
        return;
      }
      if (first && first.side === side) {
        window.clearTimeout(first.timer);
        pending.current = null;
        seekBy(side === "back" ? -SIDE_STEP : SIDE_STEP);
        setHint({ side, key: Date.now() });
        return;
      }
      if (first) window.clearTimeout(first.timer);
      pending.current = {
        side,
        timer: window.setTimeout(() => {
          pending.current = null;
          toggle();
        }, DOUBLE_TAP_MS),
      };
    },
    [canSeek, seekBy, toggle],
  );

  return { onClick, hint };
}

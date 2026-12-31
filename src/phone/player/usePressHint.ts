import { useCallback, useEffect, useState } from "react";

/** How long the hint of what was pressed stays; the press-* animations in
 *  styles.css run for it. */
export const HINT_MS = 800;

/** The seconds skipped, or what the play button did. */
export type Hint = number | "play" | "pause";

/** What was just pressed, for PressHint to show over the picture. */
export function usePressHint() {
  const [hint, setHint] = useState<Hint | null>(null);
  useEffect(() => {
    if (hint === null) return;
    const timer = setTimeout(() => setHint(null), HINT_MS);
    return () => clearTimeout(timer);
  }, [hint]);
  /** Presses in a row the same way add up. */
  const showSkip = useCallback(
    (delta: number) =>
      setHint((h) =>
        typeof h === "number" && h > 0 === delta > 0 ? h + delta : delta,
      ),
    [],
  );
  return {
    hint,
    showSkip,
    showToggle: setHint as (to: "play" | "pause") => void,
  };
}

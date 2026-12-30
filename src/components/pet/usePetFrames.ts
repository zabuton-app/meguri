// Steps through the frames of one pet state, whichever way they are drawn.
import { useEffect, useEffectEvent, useState } from "react";

export interface PetFramesOptions {
  /** Hold the current frame (the pet is covered by a modal). */
  paused: boolean;
  /**
   * Reduced motion: show one frame per state instead of animating. A one-shot
   * state still reports done after the time its frames would have taken, so
   * whatever follows it keeps its timing.
   */
  still: boolean;
  /** The frame shown while `still`. */
  stillFrame: number;
  /** A one-shot state played through. Never called for looping states. */
  onDone: () => void;
}

/**
 * The index of the frame to show. `durations` must keep its identity between
 * renders. The frames begin from the first one on mount, so mount with a `key`
 * that changes whenever the state (re)starts.
 */
export function usePetFrames(
  { durations, loop }: { durations: readonly number[]; loop: boolean },
  { paused, still, stillFrame, onDone }: PetFramesOptions,
): number {
  const count = durations.length;
  const [index, setIndex] = useState(0);
  const done = useEffectEvent(onDone);

  useEffect(() => {
    if (paused) return;
    if (loop) {
      if (still) return;
      const id = setTimeout(
        () => setIndex((index + 1) % count),
        durations[index],
      );
      return () => clearTimeout(id);
    }
    if (still) {
      const total = durations.reduce((sum, ms) => sum + ms, 0);
      const id = setTimeout(done, total);
      return () => clearTimeout(id);
    }
    const id = setTimeout(
      () => (index === count - 1 ? done() : setIndex(index + 1)),
      durations[index],
    );
    return () => clearTimeout(id);
  }, [durations, loop, count, index, paused, still]);

  return still ? stillFrame : index;
}

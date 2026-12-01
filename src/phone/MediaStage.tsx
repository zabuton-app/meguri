import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Loader2 } from "lucide-react";
import type { FileRow } from "@/ipc/types";
import type { StepDir } from "./neighbors";
import { Thumb } from "./Thumb";
import { SLIDE_MS, useSwipe } from "./useSwipe";

type Neighbor = FileRow | "more" | null;

/**
 * The media box. A swipe slides the media inside it, with the previous or
 * next file's thumbnail coming in beside it, as in a photo app; nothing
 * outside the box moves. Without `onStep` it is the media alone.
 */
export function MediaStage({
  peek,
  onStep,
  children,
}: {
  /** The row a step would open that way. */
  peek?: (dir: StepDir) => Neighbor;
  /** Opens the next (1) or previous (-1) file; resolves false when there is none. */
  onStep?: (dir: StepDir) => Promise<boolean>;
  children: ReactNode;
}) {
  if (!onStep) return children;
  return (
    <SwipeStage peek={peek} onStep={onStep}>
      {children}
    </SwipeStage>
  );
}

function SwipeStage({
  peek,
  onStep,
  children,
}: {
  peek?: (dir: StepDir) => Neighbor;
  onStep: (dir: StepDir) => Promise<boolean>;
  children: ReactNode;
}) {
  // The neighbors as of the gesture's start: rendered from state, consulted
  // by the gesture through the ref (the gesture runs outside render).
  const [prev, setPrev] = useState<Neighbor>(null);
  const [next, setNext] = useState<Neighbor>(null);
  const nearRef = useRef<{ prev: Neighbor; next: Neighbor } | null>(null);

  const canGo = useCallback((dir: StepDir) => {
    const near = nearRef.current;
    // Without a list to look in, let the step decide.
    if (!near) return true;
    return (dir === 1 ? near.next : near.prev) !== null;
  }, []);

  // A key step, back or popstate can replace this file view during the
  // slide; stepping then would skip past the file that replaced it.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const swipe = useCallback(
    async (dir: StepDir) => {
      // Let the strip slide on to the neighbor before the file switches;
      // the switch remounts the box at rest.
      await new Promise((r) => setTimeout(r, SLIDE_MS));
      if (!alive.current) return false;
      return onStep(dir);
    },
    [onStep],
  );
  const { ref, style } = useSwipe(swipe, peek && canGo);

  return (
    <div
      ref={ref}
      data-stage
      className="relative overflow-hidden"
      onPointerDownCapture={(e) => {
        if (!peek || !e.isPrimary) return;
        // Read now rather than in render: peek looks at the library's rows,
        // which live in a ref.
        const near = { prev: peek(-1), next: peek(1) };
        nearRef.current = near;
        setPrev(near.prev);
        setNext(near.next);
      }}
    >
      {/* Moved only during a gesture: the neighbors sit outside the box's
          width, so the strip needs no transform at rest. */}
      <div style={style} className="relative">
        <Slot neighbor={prev} className="right-full" />
        {children}
        <Slot neighbor={next} className="left-full" />
      </div>
    </div>
  );
}

function Slot({
  neighbor,
  className,
}: {
  neighbor: Neighbor;
  className: string;
}) {
  if (!neighbor) return null;
  return (
    <div aria-hidden className={`absolute inset-y-0 flex w-full ${className}`}>
      {neighbor === "more" ? (
        <Loader2 className="m-auto h-8 w-8 animate-spin text-muted" />
      ) : (
        <Thumb
          file={neighbor}
          contain
          // Clipped out of view until a drag, which lazy loading would wait for.
          loading="eager"
          className="h-full w-full bg-transparent"
          iconClassName="h-12 w-12"
        />
      )}
    </div>
  );
}

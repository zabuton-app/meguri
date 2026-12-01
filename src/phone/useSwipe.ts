import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefCallback,
} from "react";
import type { StepDir } from "./neighbors";

/** Travel before a gesture is judged horizontal or not. */
const DECIDE_PX = 10;
/** How much more horizontal than vertical a swipe must be. */
const HORIZONTAL_RATIO = 1.5;
/** A release past max(this, a quarter of the width) commits. */
const COMMIT_PX = 60;
const COMMIT_WIDTH = 0.25;
/** A shorter flick commits when it moved at least this far, this fast. */
const FLICK_PX = 30;
const FLICK_PX_PER_MS = 0.5;
/** How long the strip takes to slide on or back. */
export const SLIDE_MS = 200;
const TRANSITION = `transform ${SLIDE_MS}ms ease-out`;
/** The share of the finger's travel followed where there is nothing to go to. */
const RESISTANCE = 0.2;

interface Gesture {
  id: number;
  x0: number;
  y0: number;
  t0: number;
  /** null until DECIDE_PX of travel decides it. */
  horizontal: boolean | null;
}

const zoomed = () => (window.visualViewport?.scale ?? 1) > 1;
const touchAction = () => (zoomed() ? "auto" : "pan-y pinch-zoom");

/**
 * Swipe left/right to step to the next/previous file. `ref` goes on the
 * element that takes the gesture, `style` on the element that follows the
 * finger. `onSwipe` resolves true when it opened a neighbor, false to spring
 * back. A gesture that starts inside `[data-no-swipe]` is left alone.
 * `canGo` false for a direction (an end of the list) makes the drag that way
 * follow the finger only a little and always spring back.
 */
export function useSwipe(
  onSwipe: (dir: StepDir) => Promise<boolean>,
  canGo?: (dir: StepDir) => boolean,
): {
  ref: RefCallback<HTMLElement>;
  style: CSSProperties;
} {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [offset, setOffset] = useState(0);
  const [animate, setAnimate] = useState(false);
  // Stable, so React does not detach and reattach the element every render.
  const ref = useCallback((node: HTMLElement | null) => {
    // Vertical scrolling and pinch zoom stay with the browser; horizontal is
    // ours. A pinch sends pointercancel, which springs back.
    if (node) node.style.touchAction = touchAction();
    setEl(node);
  }, []);
  const onSwipeRef = useRef(onSwipe);
  const canGoRef = useRef(canGo);
  useEffect(() => {
    onSwipeRef.current = onSwipe;
    canGoRef.current = canGo;
  });

  useEffect(() => {
    if (!el) return;
    let g: Gesture | null = null;
    // Zoomed in, a sideways drag pans the page: the browser gets it back.
    const vv = window.visualViewport;
    const onZoom = () => {
      el.style.touchAction = touchAction();
    };
    vv?.addEventListener("resize", onZoom);
    let pending = false;
    let swallowClick = false;
    // A left drag (dx < 0) heads for the next file.
    const open = (dx: number) => canGoRef.current?.(dx < 0 ? 1 : -1) ?? true;

    const springBack = () => {
      setAnimate(true);
      setOffset(0);
    };

    const down = (e: PointerEvent) => {
      // A click that never followed the last swipe must not eat this tap's.
      swallowClick = false;
      if (!e.isPrimary || pending) return;
      // A new primary pointer replaces a gesture whose release never came
      // (a mouse let go outside before capture was taken).
      g = null;
      if ((e.target as Element | null)?.closest?.("[data-no-swipe]")) return;
      if (zoomed()) return;
      g = {
        id: e.pointerId,
        x0: e.clientX,
        y0: e.clientY,
        t0: e.timeStamp,
        horizontal: null,
      };
    };

    const move = (e: PointerEvent) => {
      if (!g || e.pointerId !== g.id || g.horizontal === false) return;
      // A mouse moving with no button down lost its release outside.
      if (e.pointerType === "mouse" && e.buttons === 0) {
        g = null;
        return;
      }
      const dx = e.clientX - g.x0;
      const dy = e.clientY - g.y0;
      if (g.horizontal === null) {
        if (Math.hypot(dx, dy) < DECIDE_PX) return;
        g.horizontal = Math.abs(dx) > HORIZONTAL_RATIO * Math.abs(dy);
        // A vertical gesture belongs to the browser's scrolling.
        if (!g.horizontal) return;
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // Capture is a nicety; the gesture still works without it.
        }
      }
      setAnimate(false);
      setOffset(open(dx) ? dx : dx * RESISTANCE);
    };

    const up = (e: PointerEvent) => {
      if (!g || e.pointerId !== g.id) return;
      const { horizontal, x0, t0 } = g;
      g = null;
      if (!horizontal) return;
      // The video toggles play on click; a swipe is not a tap.
      swallowClick = true;
      const dx = e.clientX - x0;
      const dist = Math.abs(dx);
      const width = el.getBoundingClientRect().width;
      const elapsed = e.timeStamp - t0;
      const far = dist >= Math.max(COMMIT_PX, COMMIT_WIDTH * width);
      const flick =
        dist >= FLICK_PX && (elapsed <= 0 || dist / elapsed > FLICK_PX_PER_MS);
      if ((!far && !flick) || !open(dx)) {
        springBack();
        return;
      }
      const dir: StepDir = dx < 0 ? 1 : -1;
      setAnimate(true);
      setOffset(-dir * (width || window.innerWidth));
      pending = true;
      onSwipeRef.current(dir).then(
        (opened) => {
          pending = false;
          if (opened) {
            // The new file is already in place; no slide back in.
            setAnimate(false);
            setOffset(0);
          } else springBack();
        },
        () => {
          pending = false;
          springBack();
        },
      );
    };

    const cancel = (e: PointerEvent) => {
      if (!g || e.pointerId !== g.id) return;
      const { horizontal } = g;
      g = null;
      if (horizontal) springBack();
    };

    const click = (e: MouseEvent) => {
      if (!swallowClick) return;
      swallowClick = false;
      // From a key (no pointer), so not the end of a swipe.
      if (e.detail === 0) return;
      e.stopPropagation();
      e.preventDefault();
    };

    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", cancel);
    el.addEventListener("click", click, true);
    return () => {
      vv?.removeEventListener("resize", onZoom);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", cancel);
      el.removeEventListener("click", click, true);
    };
  }, [el]);

  return {
    ref,
    style: {
      // No transform at rest: any transform makes the element the containing
      // block of position: fixed descendants (the fallback fullscreen layer).
      transform: offset ? `translateX(${offset}px)` : undefined,
      transition: animate ? TRANSITION : undefined,
    },
  };
}

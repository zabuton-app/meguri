// How large the phone app draws everything, set with the "Aa" buttons now
// that a pinch no longer zooms the page (#805). CSS zoom on the page scales
// the text, buttons, thumbnails and spacing together, and the layout reflows
// to the screen's width instead of being magnified past it.
import { useCallback, useState } from "react";

const KEY = "meguri-phone-scale";
export const SCALES = [0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6];

function load(): number {
  try {
    const v = Number(localStorage.getItem(KEY));
    return SCALES.includes(v) ? v : 1;
  } catch {
    return 1;
  }
}

function apply(scale: number): void {
  const root = document.documentElement.style;
  root.zoom = scale === 1 ? "" : String(scale);
  // Zoom scales viewport units too: a height of 100dvh would end short of the
  // screen when smaller and run past it when larger. Heights taken from the
  // screen divide by this to undo it.
  if (scale === 1) root.removeProperty("--phone-scale");
  else root.setProperty("--phone-scale", String(scale));
}

/** Before the first render, so the app never draws at the wrong size. */
export function applyStoredScale(): void {
  apply(load());
}

export function useScale(): [number, (scale: number) => void] {
  const [scale, setScaleState] = useState(load);
  const setScale = useCallback((next: number) => {
    setScaleState(next);
    apply(next);
    try {
      if (next === 1) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, String(next));
    } catch {
      // Storage may be blocked; the size then lasts until reload.
    }
  }, []);
  return [scale, setScale];
}

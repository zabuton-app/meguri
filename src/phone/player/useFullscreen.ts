import { useEffect, useState } from "react";

/** Fullscreen on `el` via requestFullscreen; where that is missing, a fixed layer (`fallback: true`). */
export function useFullscreen(el: HTMLElement | null): {
  active: boolean;
  fallback: boolean;
  toggle(): void;
} {
  const [real, setReal] = useState(false);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    if (!el) return;
    const sync = () => setReal(document.fullscreenElement === el);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, [el]);

  function toggle() {
    if (real) {
      void document.exitFullscreen().catch(() => {});
    } else if (fallback) {
      setFallback(false);
    } else if (el && typeof el.requestFullscreen === "function") {
      // iPhone Safari has no Element.requestFullscreen and takes the layer branch below; a rejection here (e.g. a denied request) falls back the same way.
      void Promise.resolve(el.requestFullscreen()).catch(() =>
        setFallback(true),
      );
    } else {
      setFallback(true);
    }
  }

  return { active: real || fallback, fallback, toggle };
}

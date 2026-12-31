import { useEffect, useRef, type ReactNode } from "react";

/**
 * Keeps its children visible while something else is fullscreen: only the top
 * layer is painted then, so the children join it as a popover. The box is not
 * moved, or the toasts it holds would be mounted anew and lost. A popover only
 * while fullscreen, since a closed one is not painted at all.
 */
export function FullscreenLayer({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sync = () => {
      const el = ref.current;
      if (!el) return;
      // Off first: shown again, it goes above an element fullscreen since.
      el.removeAttribute("popover");
      if (!document.fullscreenElement) return;
      el.setAttribute("popover", "manual");
      el.showPopover();
    };
    sync();
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  return (
    <div
      ref={ref}
      // Undoes the browser's own look for a popover.
      className="m-0 overflow-visible border-0 bg-transparent p-0 text-inherit"
    >
      {children}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";

/** At most this many distinct frames per file, as the desktop's hover preview. */
export const FRAME_STEPS = 200;

export function frameStep(duration: number): number {
  return Math.max(1, duration / FRAME_STEPS);
}

/** Snaps a time down to its step so a drag asks the host for few distinct frames. */
export function quantizeFrameTime(sec: number, duration: number): number {
  const step = frameStep(duration);
  return Math.round(Math.floor(sec / step) * step * 1000) / 1000;
}

export function frameUrl(
  origin: string,
  workspaceId: string,
  fileId: number,
  sec: number,
): string {
  return `${origin}/ws/${workspaceId}/frame/${fileId}?t=${sec}&q=low`;
}

/**
 * The URL to show for `wanted`. Each frame is an extraction on the host, so one image loads at a time and only the latest
 * wanted one is kept while it does. Loaded URLs show at once; null until the
 * first one loads.
 */
export function useFramePreview(wanted: string | null): string | null {
  const [shown, setShown] = useState<string | null>(null);
  // Mutated as frames load; read in render, so it lives in state, not a ref.
  const [loaded] = useState(() => new Set<string>());
  // A failed frame is not asked again, or a resting finger would re-request it forever.
  const failed = useRef(new Set<string>());
  const latest = useRef<string | null>(null);
  const busy = useRef(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    latest.current = wanted;
    pump();

    function pump() {
      const url = latest.current;
      if (
        busy.current ||
        url === null ||
        loaded.has(url) ||
        failed.current.has(url)
      )
        return;
      busy.current = true;
      const img = new Image();
      img.onload = () => {
        busy.current = false;
        if (!alive.current) return;
        loaded.add(url);
        // Even a stale frame beats an empty bubble while the newest loads.
        setShown(url);
        pump();
      };
      img.onerror = () => {
        busy.current = false;
        failed.current.add(url);
        if (alive.current) pump();
      };
      img.src = url;
    }
  }, [wanted, loaded]);

  if (wanted === null) {
    // The next drag starts from the time alone, not from this drag's last frame.
    if (shown !== null) setShown(null);
    return null;
  }
  return loaded.has(wanted) ? wanted : shown;
}

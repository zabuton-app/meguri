import { useCallback, useState } from "react";

export type ViewMode = "list" | "grid";

const KEY = "meguri-phone-view";

function load(): ViewMode {
  try {
    return localStorage.getItem(KEY) === "grid" ? "grid" : "list";
  } catch {
    return "list";
  }
}

export function useViewMode(): [ViewMode, (m: ViewMode) => void] {
  const [mode, setMode] = useState<ViewMode>(load);
  const set = useCallback((m: ViewMode) => {
    setMode(m);
    try {
      localStorage.setItem(KEY, m);
    } catch {
      // Storage may be blocked; the choice then lasts until reload.
    }
  }, []);
  return [mode, set];
}

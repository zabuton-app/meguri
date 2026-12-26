// Which spectrum pattern this phone draws, or none. Its own choice, apart
// from the desktop's preference, with the same default.
import { useCallback, useState } from "react";
import {
  DEFAULT_SPECTRUM_PATTERN,
  isSpectrumPattern,
  type SpectrumPattern,
} from "@/audio/spectrumPatterns";

const KEY = "meguri-phone-spectrum";
const OFF = "off";

function load(): SpectrumPattern | null {
  try {
    const v = localStorage.getItem(KEY);
    if (v === OFF) return null;
    return isSpectrumPattern(v) ? v : DEFAULT_SPECTRUM_PATTERN;
  } catch {
    return DEFAULT_SPECTRUM_PATTERN;
  }
}

export function useSpectrumChoice(): [
  SpectrumPattern | null,
  (p: SpectrumPattern | null) => void,
] {
  const [choice, setChoice] = useState(load);
  const set = useCallback((p: SpectrumPattern | null) => {
    setChoice(p);
    try {
      localStorage.setItem(KEY, p ?? OFF);
    } catch {
      // Storage may be blocked; the choice then lasts until reload.
    }
  }, []);
  return [choice, set];
}

// The phone's audio player, shared by the file view and the bar over the
// library. Apart from the provider so its file exports only components.
import { createContext, useContext } from "react";
import type { SpectrumPattern } from "@/audio/spectrumPatterns";
import type { FileRow } from "@/ipc/types";
import type { StepDir } from "../neighbors";
import type { Player } from "./usePlayer";

/** Opens the file beside the loaded one; `play` is whether it was playing. */
export type Stepper = (dir: StepDir, play: boolean) => void;

export interface AudioActions {
  /**
   * Loads `file`, replacing what was loaded, and plays it unless `play` is
   * false. The file already loaded stays where it is and just plays on;
   * another starts at `startAt` seconds.
   */
  open: (file: FileRow, play?: boolean, startAt?: number) => void;
  pause: () => void;
  /** Stops and unloads the file, which hides the bar. */
  close: () => void;
  /** What next and previous in the OS media controls do; null for nothing. */
  setStepper: (step: Stepper | null) => void;
  /**
   * The analyser tapping the element, for the spectrum. Null without an
   * element or Web Audio.
   */
  ensureAnalyser: () => AnalyserNode | null;
  /** Picks the spectrum's pattern (null turns it off), for this phone. */
  setSpectrum: (pattern: SpectrumPattern | null) => void;
}

/** Stable, so using it alone does not render on every tick of the clock. */
export const AudioActionsContext = createContext<AudioActions | null>(null);

export interface LoadedAudio {
  /** Null when nothing is loaded. */
  file: FileRow | null;
  player: Player;
  /** The spectrum pattern chosen on this phone; null while it is off. */
  spectrum: SpectrumPattern | null;
}

export const LoadedAudioContext = createContext<LoadedAudio | null>(null);

export function useAudioActions(): AudioActions {
  const ctx = useContext(AudioActionsContext);
  if (!ctx) throw new Error("useAudioActions needs the AudioProvider");
  return ctx;
}

/** The loaded file and its player; renders on every tick while it plays. */
export function useLoadedAudio(): LoadedAudio {
  const ctx = useContext(LoadedAudioContext);
  if (!ctx) throw new Error("useLoadedAudio needs the AudioProvider");
  return ctx;
}

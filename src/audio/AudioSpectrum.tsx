// A live frequency spectrum of whatever the bar's element is playing, in the
// pattern chosen in Settings, drawn by SpectrumCanvas from the analyser in
// analyser.ts. It works on any surface (the detail stage, the side peek, the
// playlist stage) without those surfaces owning any audio of their own; the
// host only says which mode fits its box.
//
// Off entirely under the "audio spectrum" preference and under the OS
// reduce-motion setting.
import { useTheme } from "@/themes/ThemeProvider";
import { SpectrumCanvas } from "./SpectrumCanvas";
import type { SpectrumMode } from "./spectrumPatterns";
import { useAudioActions } from "./useAudioPlayer";
import { useSpectrumPattern } from "./useSpectrumPattern";

interface Props {
  /** Whether the host's track is the one playing in the bar. */
  active: boolean;
  /** Which box the display is in (decides the pattern's geometry). */
  mode: SpectrumMode;
  /** Positions and sizes the display's box. */
  className?: string;
}

export function AudioSpectrum({ active, mode, className }: Props) {
  const { ensureAnalyser } = useAudioActions();
  const pattern = useSpectrumPattern();
  const { theme } = useTheme();
  if (!pattern) return null;
  return (
    <SpectrumCanvas
      pattern={pattern}
      getAnalyser={ensureAnalyser}
      active={active}
      mode={mode}
      className={className}
      theme={theme}
    />
  );
}

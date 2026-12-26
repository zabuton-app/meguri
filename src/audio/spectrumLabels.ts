// The patterns' names, for the desktop's settings and the phone's sheet.
import type { TranslationKey } from "@/i18n/locales/ja";
import type { SpectrumPattern } from "./spectrumPatterns";

export const SPECTRUM_PATTERN_LABELS: Record<SpectrumPattern, TranslationKey> =
  {
    bars: "settings.audioSpectrumPatternBars",
    ring: "settings.audioSpectrumPatternRing",
    led: "settings.audioSpectrumPatternLed",
    mirror: "settings.audioSpectrumPatternMirror",
    wave: "settings.audioSpectrumPatternWave",
    area: "settings.audioSpectrumPatternArea",
    particles: "settings.audioSpectrumPatternParticles",
    strings: "settings.audioSpectrumPatternStrings",
    ridge: "settings.audioSpectrumPatternRidge",
    ripple: "settings.audioSpectrumPatternRipple",
    orbs: "settings.audioSpectrumPatternOrbs",
    barcode: "settings.audioSpectrumPatternBarcode",
  };

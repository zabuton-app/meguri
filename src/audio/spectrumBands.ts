// How the spectrum display carves the analyser's linear bins into the
// log-spaced bands it draws. Pure arithmetic, apart from the component so it
// can be tested on its own.

// 4096 gives 2048 bins (~11.7 Hz each at 48 kHz): fine enough for the
// log-spaced bands the display draws to tell the bass bands apart, while the
// ~85 ms window still follows a beat. The FFT cost at this size is negligible.
export const SPECTRUM_FFT_SIZE = 4096;
// Per-frame smoothing inside the analyser itself; the display adds its own
// decay on top so that a pause falls away rather than freezing.
export const SPECTRUM_SMOOTHING = 0.75;

// Band edges, in Hz: what music actually occupies. Above ~16 kHz most
// material is empty and would only pad the right edge with silence; below
// 60 Hz the bins are wider than the bands and the leftmost bars would only
// repeat each other.
export const LOW_HZ = 60;
export const HIGH_HZ = 16_000;

/**
 * Bin index at the lower edge of each band (plus the top edge), log-spaced
 * between LOW_HZ and HIGH_HZ and clamped to the bins that exist, so on a low
 * sample rate the bands above Nyquist collapse onto `binCount` (and are
 * skipped by the draw) rather than reading past the data.
 */
export function bandEdges(
  bars: number,
  binCount: number,
  sampleRate: number,
): number[] {
  const hzPerBin = sampleRate / 2 / binCount;
  const edges: number[] = [];
  for (let i = 0; i <= bars; i++) {
    const hz = LOW_HZ * Math.pow(HIGH_HZ / LOW_HZ, i / bars);
    edges.push(Math.min(binCount, Math.max(0, Math.round(hz / hzPerBin))));
  }
  return edges;
}

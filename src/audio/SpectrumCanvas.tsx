// The canvas behind every spectrum display: draws an analyser's levels in the
// given pattern (see spectrumPatterns.ts). It knows no player and no
// preferences, so the desktop (AudioSpectrum) and the phone's audio view share
// it; the host decides whether, what and where to draw.
//
// The host says whether its track is the one sounding (`active`); while it
// is, the levels follow the analyser every frame, and when it stops they fall
// away over a moment rather than freezing at the last frame or vanishing.
import { useEffect, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { bandEdges } from "./spectrumBands";
import {
  bandColors,
  bandCount,
  createDrawer,
  PALETTE_TOKENS,
  type SpectrumMode,
  type SpectrumPalette,
  type SpectrumPattern,
} from "./spectrumPatterns";

interface Props {
  pattern: SpectrumPattern;
  /** The analyser to draw from, or null when there is none. Called when the
   *  canvas is built, so pass a stable function. */
  getAnalyser: () => AnalyserNode | null;
  /** Whether the host's track is the one sounding. */
  active: boolean;
  /** Which box the display is in (decides the pattern's geometry). */
  mode: SpectrumMode;
  /** Positions and sizes the box (a wrapper; the canvas itself always fills
   *  it). */
  className?: string;
  /** The theme in use: its colours are read again when this changes. */
  theme?: string;
}

// How fast a level chases its target, in 1/s: quick on the way up so a beat
// lands, slower on the way down so it falls rather than cuts. Applied as an
// exponential step (1 - e^(-rate·dt)), so the fall takes the same moment at
// any frame rate: a full bar drains in about 0.9 s.
const ATTACK = 22;
const RELEASE = 6;
// Levels below this are treated as silent: a drained, paused display stops
// asking for frames.
const MIN_LEVEL = 0.005;
// The patterns have no fine detail; beyond this the bitmap only costs memory
// and fill — and on a large stage even 2x is more fill per frame than a
// software rasteriser enjoys, so the bitmap's long edge is capped as well.
const MAX_DPR = 2;
const MAX_BITMAP_EDGE = 2048;
// A frame can stall (a hidden window); clamp the step so the levels do not
// leap when it resumes.
const MAX_DT = 0.05;

/** `color` as the #rrggbb the patterns do their arithmetic on. The phone gets
 *  the host's colours as computed there (`rgb(…)`, `oklch(…)`), so any other
 *  notation is painted to a pixel and read back. */
function toHex(color: string): string {
  if (/^#([\da-f]{3}|[\da-f]{6})$/i.test(color)) return color;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const g = canvas.getContext("2d");
  if (!g) return "#ffffff";
  g.fillStyle = color;
  g.fillRect(0, 0, 1, 1);
  const [r, green, b] = g.getImageData(0, 0, 1, 1).data;
  return `#${[r, green, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function readPalette(el: Element): SpectrumPalette {
  const cs = getComputedStyle(el);
  const entries = Object.entries(PALETTE_TOKENS).map(([key, token]) => [
    key,
    toHex(cs.getPropertyValue(`--c-${token}`).trim() || "#ffffff"),
  ]);
  return Object.fromEntries(entries) as SpectrumPalette;
}

export function SpectrumCanvas({
  pattern,
  getAnalyser,
  active,
  mode,
  className,
  theme,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Band levels (0..1) carried across effect runs, so a pause → play within a
  // fall does not restart from zero and a resize keeps the current picture.
  const levelsRef = useRef<Float32Array | null>(null);
  // `active` is read by the frame loop through a ref rather than being a
  // dependency: a play/pause must not tear the loop, the observers and the
  // buffers down and up again (and blank a frame in between).
  const activeRef = useRef(active);
  useLayoutEffect(() => {
    activeRef.current = active;
  }, [active]);
  // Restarts the loop after it stopped on a drained display; set by the
  // effect below, called when `active` flips back on.
  const kickRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (active) kickRef.current?.();
  }, [active]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const g = canvas.getContext("2d");
    if (!g) return;
    const analyser = getAnalyser();
    if (!analyser) return;

    const bars = bandCount(pattern, mode);
    const bins = analyser.frequencyBinCount;
    const data = new Uint8Array(bins);
    const edges = bandEdges(bars, bins, analyser.context.sampleRate);
    if (!levelsRef.current || levelsRef.current.length !== bars)
      levelsRef.current = new Float32Array(bars);
    const levels = levelsRef.current;
    // Built per effect run: a pattern with motion of its own (particles, a
    // trail) starts afresh with the pattern, the mode or the theme.
    const draw = createDrawer(pattern);

    // The theme is an effect dependency, so the palette is read once per
    // theme — but from the first frame, not here: ThemeProvider writes the
    // new `data-theme` in its own effect, which runs after this one (effects
    // flush child-first), so reading now would see the old theme's colours.
    let palette: SpectrumPalette | null = null;
    let colors: string[] = [];
    let dpr = 1;
    let width = 0;
    let height = 0;
    const wantedDpr = () =>
      Math.min(
        window.devicePixelRatio || 1,
        MAX_DPR,
        MAX_BITMAP_EDGE / Math.max(1, canvas.clientWidth, canvas.clientHeight),
      );
    // The bitmap is sized only for a frame that draws, and given up (to a
    // single pixel) while the display rests: a stage-sized bitmap is several
    // megabytes, and most displays — every card on Discovery but the one
    // playing, a paused peek — are resting most of the time.
    let dirty = true;
    const resize = () => {
      dirty = false;
      dpr = wantedDpr();
      width = Math.max(1, canvas.clientWidth);
      height = Math.max(1, canvas.clientHeight);
      const bw = Math.round(width * dpr);
      const bh = Math.round(height * dpr);
      if (canvas.width !== bw) canvas.width = bw;
      if (canvas.height !== bh) canvas.height = bh;
    };
    const rest = () => {
      if (canvas.width !== 1) canvas.width = 1;
      if (canvas.height !== 1) canvas.height = 1;
      dirty = true;
    };

    let raf = 0;
    let last = 0;
    // Whether the drawer still had motion of its own on the previous frame.
    let busy = false;
    // When the display was built, for the patterns that move on their own;
    // unlike `last` it is not reset when the loop rests.
    let start = 0;
    const frame = (now: number) => {
      raf = 0;
      if (!palette) {
        palette = readPalette(canvas);
        colors = bandColors(palette, bars);
      }
      const active = activeRef.current;
      // Nothing sounding, nothing on screen and nothing still moving: rest
      // without painting a frame only to discard it.
      if (!active && !busy && !levels.some((l) => l > 0)) {
        last = 0;
        rest();
        return;
      }
      // A move to a display with another scale changes the ratio without
      // changing the CSS box, which the ResizeObserver would not notice.
      if (dirty || wantedDpr() !== dpr) resize();
      const dt = last ? Math.min(MAX_DT, (now - last) / 1000) : 1 / 60;
      last = now;
      if (!start) start = now;
      const t = (now - start) / 1000;
      if (active) analyser.getByteFrequencyData(data);
      let visible = false;
      for (let i = 0; i < bars; i++) {
        const from = edges[i];
        let target = 0;
        if (active && from < bins) {
          const to = Math.min(bins, Math.max(from + 1, edges[i + 1]));
          let sum = 0;
          for (let b = from; b < to; b++) sum += data[b];
          target = sum / (to - from) / 255;
        }
        const cur = levels[i];
        const rate = target > cur ? ATTACK : RELEASE;
        const next = cur + (target - cur) * (1 - Math.exp(-rate * dt));
        levels[i] = next < MIN_LEVEL ? 0 : next;
        if (levels[i] > 0) visible = true;
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, width, height);
      // The context outlives a pattern switch (same element, same context):
      // save/restore around the drawer so none inherits another's state.
      g.save();
      busy = draw({
        g,
        w: width,
        h: height,
        mode,
        levels,
        palette,
        colors,
        active,
        t,
        dt,
      });
      g.restore();
      // Keep going while there is something on screen (a fall in progress,
      // a pattern's own motion still playing out) or the track is sounding;
      // a drained, paused display costs nothing — and shows nothing, so a
      // pattern that draws a resting trace at zero (a flat scope line, faint
      // barcode lines) does not leave it behind.
      if (active || visible || busy) raf = requestAnimationFrame(frame);
      else {
        last = 0;
        rest();
      }
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };
    kickRef.current = kick;
    kick();

    // Follow the box: the peek is resizable, the stage follows the window.
    const ro =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            dirty = true;
            kick();
          });
    ro?.observe(canvas);

    return () => {
      kickRef.current = null;
      if (raf) cancelAnimationFrame(raf);
      ro?.disconnect();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [pattern, mode, getAnalyser, theme]);

  return (
    // The wrapper takes the host's box; the canvas fills it. A canvas is a
    // replaced element, so an unset dimension would follow the bitmap size
    // this component keeps setting, and the two would chase each other
    // through the ResizeObserver forever.
    <div className={cn("pointer-events-none", className)} aria-hidden>
      <canvas
        ref={canvasRef}
        data-testid="audio-spectrum"
        data-pattern={pattern}
        className="block h-full w-full"
      />
    </div>
  );
}

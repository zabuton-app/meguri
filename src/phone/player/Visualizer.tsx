import { useEffect, useRef } from "react";

const SIZE = 240;
const FFT_SIZE = 64;

type AudioContextCtor = typeof AudioContext;

function contextCtor(): AudioContextCtor | undefined {
  const w = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return w.AudioContext ?? w.webkitAudioContext;
}

/** Whether the browser has Web Audio (AudioContext or webkitAudioContext). */
export function hasWebAudio(): boolean {
  return contextCtor() !== undefined;
}

/**
 * Routes `media` through an analyser. Call it synchronously from a tap: a
 * context made outside a user gesture can stay suspended, and a routed element
 * only sounds through its context. A source can be created once per element.
 */
export function connectAnalyser(media: HTMLMediaElement): {
  ctx: AudioContext;
  analyser: AnalyserNode;
} | null {
  const Ctor = contextCtor();
  if (!Ctor) return null;
  const ctx = new Ctor();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = FFT_SIZE;
  ctx.createMediaElementSource(media).connect(analyser);
  analyser.connect(ctx.destination);
  void ctx.resume().catch(() => {});
  return { ctx, analyser };
}

/** Draws frequency bars; the graph stays connected while `active` is false. */
export function Visualizer({
  analyser,
  active,
  playing,
}: {
  analyser: AnalyserNode | null;
  active: boolean;
  playing: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dpr = window.devicePixelRatio || 1;

  useEffect(() => {
    const canvas = canvasRef.current;
    const g = canvas?.getContext("2d");
    if (!active || !playing || !analyser || !canvas || !g) return;
    const bins = new Uint8Array(analyser.frequencyBinCount);
    const color = getComputedStyle(document.documentElement)
      .getPropertyValue("--c-primary")
      .trim();
    let frame = 0;
    const draw = () => {
      analyser.getByteFrequencyData(bins);
      g.clearRect(0, 0, canvas.width, canvas.height);
      g.fillStyle = color;
      const slot = canvas.width / bins.length;
      bins.forEach((v, i) => {
        const h = Math.max((v / 255) * canvas.height, dpr);
        g.fillRect(i * slot + slot * 0.15, canvas.height - h, slot * 0.7, h);
      });
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [active, playing, analyser, dpr]);

  return (
    <canvas
      ref={canvasRef}
      width={SIZE * dpr}
      height={SIZE * dpr}
      hidden={!active}
      style={{ width: SIZE, height: SIZE }}
      aria-hidden
    />
  );
}

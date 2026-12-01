import { useEffect, useRef, useState } from "react";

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
 * Draws frequency bars for `media`. The audio graph is built on the first
 * `play` (a user gesture, which browsers require to start a context) and stays
 * connected while `active` is false: once an element is routed through a
 * context it only sounds through it, so only the drawing stops.
 */
export function Visualizer({
  media,
  active,
}: {
  media: HTMLMediaElement;
  active: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [playing, setPlaying] = useState(!media.paused);

  useEffect(() => {
    const connect = () => {
      const Ctor = contextCtor();
      if (!Ctor) return;
      if (ctxRef.current) {
        void ctxRef.current.resume().catch(() => {});
        return;
      }
      const ctx = new Ctor();
      const node = ctx.createAnalyser();
      node.fftSize = FFT_SIZE;
      // A source can be created once per element, hence once per context here.
      ctx.createMediaElementSource(media).connect(node);
      node.connect(ctx.destination);
      ctxRef.current = ctx;
      setAnalyser(node);
    };
    const onPlay = () => {
      connect();
      setPlaying(true);
    };
    const onStop = () => setPlaying(false);
    media.addEventListener("play", onPlay);
    media.addEventListener("pause", onStop);
    media.addEventListener("ended", onStop);
    // Mounted after playback began: no play event will come.
    if (!media.paused) onPlay();
    return () => {
      media.removeEventListener("play", onPlay);
      media.removeEventListener("pause", onStop);
      media.removeEventListener("ended", onStop);
      void ctxRef.current?.close().catch(() => {});
      ctxRef.current = null;
      setAnalyser(null);
    };
  }, [media]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const g = canvas?.getContext("2d");
    if (!active || !playing || !analyser || !canvas || !g) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = SIZE * dpr;
    canvas.height = SIZE * dpr;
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
  }, [active, playing, analyser]);

  return (
    <canvas
      ref={canvasRef}
      hidden={!active}
      style={{ width: SIZE, height: SIZE }}
      aria-hidden
    />
  );
}

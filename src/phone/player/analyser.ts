// The phone's Web Audio tap behind the spectrum. Not the desktop's
// (src/audio/analyser.ts): a phone's browser starts a context only from a tap
// and stops it on its own (a call, another app), and here the element comes
// and goes.
import { SPECTRUM_FFT_SIZE, SPECTRUM_SMOOTHING } from "@/audio/spectrumBands";

function contextCtor(): typeof AudioContext | undefined {
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext;
}

/** Whether the browser has Web Audio (AudioContext or webkitAudioContext). */
export function hasWebAudio(): boolean {
  return contextCtor() !== undefined;
}

export interface AudioGraph {
  analyser: AnalyserNode;
  close: () => void;
}

/**
 * Taps `media` with an analyser. Null without Web Audio, or when the browser
 * gives no context; the element then just plays.
 *
 * A routed element only sounds through its context, and that cannot be
 * undone. So the element is routed only once the context runs: opened without
 * a tap (a link, a reload), it plays on its own, and the next tap starts the
 * context. The analyser reads silence until then.
 */
export function connectAnalyser(media: HTMLMediaElement): AudioGraph | null {
  const Ctor = contextCtor();
  if (!Ctor) return null;
  let ctx: AudioContext;
  let analyser: AnalyserNode;
  try {
    ctx = new Ctor();
    analyser = ctx.createAnalyser();
    analyser.fftSize = SPECTRUM_FFT_SIZE;
    analyser.smoothingTimeConstant = SPECTRUM_SMOOTHING;
    analyser.connect(ctx.destination);
  } catch {
    return null;
  }
  const wake = () => {
    if (ctx.state !== "running" && ctx.state !== "closed")
      void ctx.resume().catch(() => {});
  };
  let routed = false;
  const onState = () => {
    if (ctx.state === "running") {
      if (routed) return;
      routed = true;
      ctx.createMediaElementSource(media).connect(analyser);
    } else if (routed && !media.paused) wake();
  };
  ctx.addEventListener("statechange", onState);
  media.addEventListener("play", wake);
  document.addEventListener("click", wake, true);
  wake();
  onState();
  return {
    analyser,
    close: () => {
      ctx.removeEventListener("statechange", onState);
      media.removeEventListener("play", wake);
      document.removeEventListener("click", wake, true);
      void ctx.close().catch(() => {});
    },
  };
}

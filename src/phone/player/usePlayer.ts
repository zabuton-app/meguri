import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { withStreamSeek } from "@/lib/mediaSrc";
import { NORMAL_SPEED } from "@/lib/playbackSpeed";
import type { PlayReport } from "../recording";

/** Presses within this window make one remux reload instead of one each. */
export const REMUX_SEEK_DELAY_MS = 300;

export interface PlayerOptions {
  /** mediaSrcOf(location.origin, workspaceId, fileId) */
  src: string;
  remuxed: boolean;
  /** file.duration; null or 0 when unknown */
  duration: number | null;
  /** Start playing once the file has loaded (read when the player mounts). */
  autoPlay?: boolean;
  /** Seconds to start at. Read when the file changes: a later value does not
   *  move one that is open. */
  startAt?: number;
  /** Hears of the plays and the positions, to record them. */
  report?: PlayReport;
}

export interface Player {
  /** Callback ref for the <video>/<audio> element. */
  ref: (el: HTMLMediaElement | null) => void;
  /** The element's current src (with ?t= after a remux seek). */
  src: string;
  /** Seconds; the pending target while a remux seek loads. */
  position: number;
  /** Null when unknown. */
  duration: number | null;
  /** False only for remuxed without a known duration. */
  canSeek: boolean;
  playing: boolean;
  playFailed: boolean;
  speed: number;
  play(): void;
  pause(): void;
  toggle(): void;
  setSpeed(speed: number): void;
  /** Clamped to [0, duration]. */
  seek(sec: number): void;
  /** From the pending target when one exists. */
  seekBy(delta: number): void;
}

/** Plays `el`, loading it again first if it failed (the host was away). */
export function playElement(el: HTMLMediaElement) {
  if (el.error) {
    const at = el.currentTime;
    // Goes back to the start; the time set now is where it begins once loaded.
    el.load();
    el.currentTime = at;
  }
  // Refused without a tap (a link opened on a fresh page): it stays paused.
  void el.play().catch(() => {});
}

/** A converted stream starts where its URL says, at a whole second. */
const streamFrom = (base: string, at: number) =>
  at === 0 ? base : withStreamSeek(base, at);

export function usePlayer(opts: PlayerOptions): Player {
  const { src: baseSrc, remuxed } = opts;
  const wanted = opts.startAt ?? 0;
  const startAt = remuxed ? Math.floor(wanted) : wanted;
  const firstSrc = remuxed ? streamFrom(baseSrc, startAt) : baseSrc;
  const [src, setSrc] = useState(firstSrc);
  const [time, setTime] = useState(startAt);
  // Where the open file started.
  const [start, setStart] = useState(startAt);
  const [pending, setPending] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [playFailed, setPlayFailed] = useState(false);
  const [speed, setSpeedState] = useState(NORMAL_SPEED);
  const [elDuration, setElDuration] = useState<number | null>(null);
  const elRef = useRef<HTMLMediaElement | null>(null);
  const speedRef = useRef(NORMAL_SPEED);

  // A new file starts over. Done during render so that no frame shows the old
  // file's src or position.
  // Also once the file turns out to be a converted one, whose start is in its
  // src.
  const [forSrc, setForSrc] = useState({ baseSrc, remuxed });
  if (forSrc.baseSrc !== baseSrc || forSrc.remuxed !== remuxed) {
    setForSrc({ baseSrc, remuxed });
    setSrc(firstSrc);
    setTime(startAt);
    setStart(startAt);
    setPending(null);
    setElDuration(null);
    setSpeedState(NORMAL_SPEED);
    // Changing src fires no pause event, so it is cleared here.
    setPlaying(false);
    setPlayFailed(false);
  }

  const cleanupRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Where the element's own clock starts in the file: the ?t= of its src.
  const offsetRef = useRef(0);
  // Where to take the element once it can go there; 0 when it is there.
  const startRef = useRef(0);
  const playingRef = useRef(false);
  const resumeRef = useRef(false);
  const baseRef = useRef(baseSrc);
  // The src last handed to the element, to see when a seek maps to the same one.
  const srcRef = useRef(baseSrc);
  const remuxedRef = useRef(remuxed);
  // Spent on the first load, or by a pause before it.
  const autoPlayRef = useRef(opts.autoPlay ?? false);
  const reportRef = useRef(opts.report);
  const durationRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);

  useLayoutEffect(() => {
    speedRef.current = speed;
    if (elRef.current) elRef.current.playbackRate = speed;
  }, [speed]);

  // A layout effect, so that no timer can fire between the commit of a new
  // file and this reset and load the previous file.
  useLayoutEffect(() => {
    baseRef.current = baseSrc;
    srcRef.current = remuxed ? streamFrom(baseSrc, start) : baseSrc;
    remuxedRef.current = remuxed;
    if (elRef.current) elRef.current.playbackRate = speedRef.current;
    offsetRef.current = remuxed ? start : 0;
    startRef.current = remuxed ? 0 : start;
    resumeRef.current = false;
    playingRef.current = false;
    clearTimer();
  }, [baseSrc, remuxed, start, clearTimer]);

  useEffect(
    () => () => {
      clearTimer();
      cleanupRef.current?.();
    },
    [clearTimer],
  );

  const ref = useCallback((el: HTMLMediaElement | null) => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    elRef.current = el;
    if (!el) return;
    const on = (type: string, fn: () => void) => {
      el.addEventListener(type, fn);
      return () => el.removeEventListener(type, fn);
    };
    const readDuration = () =>
      setElDuration(
        Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null,
      );
    const stopPlaying = () => {
      playingRef.current = false;
      setPlaying(false);
    };
    const sample = () => ({
      position: offsetRef.current + el.currentTime,
      duration: durationRef.current,
    });
    const offs = [
      on("timeupdate", () => {
        const now = sample();
        setTime(now.position);
        reportRef.current?.onTime(now);
      }),
      on("durationchange", readDuration),
      on("play", () => {
        playingRef.current = true;
        setPlaying(true);
      }),
      on("pause", () => {
        stopPlaying();
        reportRef.current?.onPause(sample());
      }),
      on("ended", () => reportRef.current?.onEnded(sample())),
      on("error", () => {
        stopPlaying();
        setPlayFailed(true);
      }),
      // A retry can fire play before the browser knows it can play the file.
      on("playing", () => {
        setPlayFailed(false);
        reportRef.current?.onPlaying();
      }),
      on("loadedmetadata", () => {
        readDuration();
        el.playbackRate = speedRef.current;
        if (startRef.current > 0) el.currentTime = startRef.current;
        startRef.current = 0;
        if (resumeRef.current || autoPlayRef.current) {
          resumeRef.current = false;
          autoPlayRef.current = false;
          void el.play().catch(() => {});
        }
      }),
    ];
    cleanupRef.current = () => offs.forEach((off) => off());
  }, []);

  const duration =
    opts.duration && opts.duration > 0
      ? opts.duration
      : remuxed
        ? null
        : elDuration;
  useLayoutEffect(() => {
    reportRef.current = opts.report;
    durationRef.current = duration;
  });
  const canSeek = !remuxed || duration !== null;
  const position = pending ?? time;

  const clamp = (sec: number) =>
    Math.min(Math.max(sec, 0), duration ?? Infinity);

  const setSpeed = (next: number) => {
    speedRef.current = next;
    setSpeedState(next);
    if (elRef.current) elRef.current.playbackRate = next;
  };

  const seek = (sec: number) => {
    if (!canSeek) return;
    const target = clamp(sec);
    if (!remuxed) {
      startRef.current = 0;
      const el = elRef.current;
      if (el) el.currentTime = target;
      setTime(target);
      return;
    }
    setPending(target);
    clearTimer();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      // The offset is the floored second that went into the URL, so that
      // offset + currentTime lands where the stream actually starts.
      const at = Math.floor(target);
      offsetRef.current = at;
      resumeRef.current = playingRef.current;
      const next = streamFrom(baseRef.current, at);
      // The same src would not reload the element, so restart its stream.
      if (next === srcRef.current) elRef.current?.load();
      srcRef.current = next;
      setSrc(next);
      setTime(at);
      setPending(null);
    }, REMUX_SEEK_DELAY_MS);
  };

  const play = () => {
    if (elRef.current) playElement(elRef.current);
  };
  const pause = () => {
    // A pause while a swapped stream loads must not be undone by the resume.
    resumeRef.current = false;
    autoPlayRef.current = false;
    elRef.current?.pause();
  };

  return {
    ref,
    src,
    position,
    duration,
    canSeek,
    playing,
    playFailed,
    speed,
    play,
    pause,
    toggle: () => (playing ? pause() : play()),
    setSpeed,
    seek,
    seekBy: (delta) => seek(position + delta),
  };
}

// What this window plays, reported to main for paired phones (#851). It reads
// the OS media session's owner (useMediaSession), so a phone sees and drives
// the same player the media keys do, and the app's volume (useVolume).
import type { PlaybackReport } from "@shared/ipc/schema";
import {
  mediaSessionOwner,
  POSITION_DRIFT_SEC,
  subscribeMediaSession,
} from "@/hooks/useMediaSession";
import { getVolume, subscribeVolume } from "@/hooks/useVolume";

const MAX_TITLE = 1024;

/** The report for now; `at` stands in for the owner's position right after a
 *  seek, as in the media session. */
export function readPlaybackReport(
  at?: number,
  now = Date.now(),
): PlaybackReport {
  const { volume, muted } = getVolume();
  const owner = mediaSessionOwner();
  if (!owner)
    return {
      file: null,
      title: null,
      playing: false,
      position: null,
      at: now,
      rate: 1,
      duration: null,
      canSeek: false,
      hasPrevious: false,
      hasNext: false,
      volume,
      muted,
    };
  const { item, actions } = owner;
  const duration =
    item.duration != null && Number.isFinite(item.duration) && item.duration > 0
      ? item.duration
      : null;
  const raw = at ?? item.position();
  const position =
    raw != null && Number.isFinite(raw)
      ? Math.min(duration ?? Infinity, Math.max(0, raw))
      : null;
  const rate = item.playbackRate?.() ?? 1;
  return {
    file: item.file ?? null,
    title: item.title.slice(0, MAX_TITLE),
    playing: item.playing,
    position,
    at: now,
    rate: Number.isFinite(rate) && rate >= 0 ? rate : 1,
    duration,
    canSeek: !!actions.seekTo,
    hasPrevious: !!actions.previous,
    hasNext: !!actions.next,
    volume,
    muted,
  };
}

/**
 * Whether `next` says something `last` does not. The position alone is left
 * out unless it strays from where `last` has run on to: the session is
 * written on every render of a player (about 4 times a second), and main runs
 * the clock itself.
 */
export function reportChanged(
  last: PlaybackReport | null,
  next: PlaybackReport,
): boolean {
  if (!last) return true;
  const { position: p0, at: a0, ...rest0 } = last;
  const { position: p1, at: a1, ...rest1 } = next;
  if (JSON.stringify(rest0) !== JSON.stringify(rest1)) return true;
  if (p0 === null || p1 === null) return p0 !== p1;
  const expected = last.playing ? p0 + ((a1 - a0) / 1000) * last.rate : p0;
  return Math.abs(p1 - expected) > POSITION_DRIFT_SEC;
}

/** Reports now and after every change until the returned stop is called. */
export function startPlaybackReport(
  send: (report: PlaybackReport) => Promise<unknown>,
): () => void {
  let last: PlaybackReport | null = null;
  const report = (at?: number) => {
    const next = readPlaybackReport(at);
    if (!reportChanged(last, next)) return;
    last = next;
    // A report main refuses leaves the last one standing there.
    send(next).catch(() => {});
  };
  const stopSession = subscribeMediaSession(report);
  const stopVolume = subscribeVolume(() => report());
  report();
  return () => {
    stopSession();
    stopVolume();
  };
}

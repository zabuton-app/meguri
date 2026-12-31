// The OS media controls (MPRIS on Linux, the System Media Transport Controls on
// Windows, Now Playing on macOS), which Chromium drives from
// `navigator.mediaSession` (#771). The app stays in the tray, so these and the
// keyboard's media keys are often the only way to reach playback.
//
// There is one session per window but several players: the bottom bar, the
// playlist player and the detail view's video. Each registers what it plays
// here, and the session shows the one that most recently started playing, the
// way useExclusivePlayback hands the sound over. A player that is paused by
// another keeps its registration, so it takes the session back as soon as the
// newer one goes away; one that stops (null item) or unmounts leaves it.
//
// The same owner is what a paired phone sees and controls (#851): see
// mediaSessionOwner, subscribeMediaSession and controlMediaSession.
import { useEffect, useRef } from "react";
import type { Kind } from "@shared/ipc/schema";

export interface MediaSessionItem {
  title: string;
  artist?: string;
  album?: string;
  /** URL of the cover image, or null for none. */
  artwork?: string | null;
  playing: boolean;
  /** Length in seconds; null when unknown (no position is shown then). */
  duration: number | null;
  /** Current position in seconds, read each time the session is updated. */
  position: () => number | null;
  /** Playback speed, read with the position; 1 when absent. */
  playbackRate?: () => number;
  /** The file it plays, for a paired phone; absent where there is none. */
  file?: { workspaceId: string; fileId: number; kind: Kind };
}

export interface MediaSessionActions {
  play: () => void;
  pause: () => void;
  /** Absent where the item cannot seek (a picture in the playlist). */
  seekTo?: (sec: number) => void;
  /** Absent where there is no queue to move through. */
  previous?: () => void;
  next?: () => void;
}

/** Seconds a seekbackward / seekforward moves when the OS names no offset. */
export const DEFAULT_SEEK_OFFSET = 10;

interface Entry {
  claimedAt: number;
  item: MediaSessionItem;
  actions: MediaSessionActions;
}

const entries = new Map<symbol, Entry>();
let claims = 0;
// What was last written, so a sync that changes nothing writes nothing.
let shownId: symbol | null = null;
let shownMetadata = "";
let shownHandlers = "";
let shownPlaying: boolean | null = null;
/** The position state last written, and when (Date.now()). */
let shownPosition: {
  duration: number;
  position: number;
  rate: number;
  at: number;
} | null = null;

/**
 * Seconds the position may stray from where the OS has run it on to before it
 * is written again. The OS runs the clock itself; writing it on every render
 * (a player renders on each timeupdate, about 4 times a second) makes Android
 * redraw the whole media notification each time, which flickers (#890).
 */
export const POSITION_DRIFT_SEC = 1;

function sessionOf(): MediaSession | null {
  return typeof navigator !== "undefined" && "mediaSession" in navigator
    ? navigator.mediaSession
    : null;
}

/** The entry that started playing last. An entry that has not played yet
 *  ranks below every one that has; among equals the later registration wins. */
function ownerId(): symbol | null {
  let best: symbol | null = null;
  let bestAt = -1;
  for (const [id, e] of entries) {
    if (e.claimedAt >= bestAt) {
      best = id;
      bestAt = e.claimedAt;
    }
  }
  return best;
}

const ACTIONS = [
  "play",
  "pause",
  "seekto",
  "seekbackward",
  "seekforward",
  "previoustrack",
  "nexttrack",
] as const satisfies readonly MediaSessionAction[];

/** The handler for one action, or null where the owner does not offer it.
 *  Handlers look the owner's actions up when called, so a fresh closure from a
 *  later render is what runs. */
function handlerFor(
  id: symbol,
  action: (typeof ACTIONS)[number],
  actions: MediaSessionActions,
): MediaSessionActionHandler | null {
  const live = () => entries.get(id);
  const seek = (sec: number) => seekEntry(id, sec);
  const seekBy = (delta: number) => {
    const at = live()?.item.position();
    if (at != null) seek(Math.max(0, at + delta));
  };
  switch (action) {
    case "play":
      return () => live()?.actions.play();
    case "pause":
      return () => live()?.actions.pause();
    case "seekto":
      return actions.seekTo
        ? (d) => {
            if (d.seekTime != null) seek(d.seekTime);
          }
        : null;
    case "seekbackward":
      return actions.seekTo
        ? (d) => seekBy(-(d.seekOffset ?? DEFAULT_SEEK_OFFSET))
        : null;
    case "seekforward":
      return actions.seekTo
        ? (d) => seekBy(d.seekOffset ?? DEFAULT_SEEK_OFFSET)
        : null;
    case "previoustrack":
      return actions.previous ? () => live()?.actions.previous?.() : null;
    case "nexttrack":
      return actions.next ? () => live()?.actions.next?.() : null;
  }
}

/** Seeks the entry and shows the time asked for at once: a video's host does
 *  not re-render on a seek, and its element can still report the old time
 *  while seeking, so the OS would otherwise keep running on from where it was. */
function seekEntry(id: symbol, sec: number) {
  const e = entries.get(id);
  if (!e?.actions.seekTo) return;
  e.actions.seekTo(sec);
  sync(sec);
}

function setHandler(
  session: MediaSession,
  action: MediaSessionAction,
  handler: MediaSessionActionHandler | null,
) {
  try {
    session.setActionHandler(action, handler);
  } catch {
    // An action this Chromium does not know; nothing to offer for it.
  }
}

function clear(session: MediaSession) {
  session.metadata = null;
  session.playbackState = "none";
  for (const action of ACTIONS) setHandler(session, action, null);
  try {
    session.setPositionState();
  } catch {
    // Nothing to clear.
  }
  shownId = null;
  shownMetadata = "";
  shownHandlers = "";
  shownPlaying = null;
  shownPosition = null;
}

type Listener = (at?: number) => void;
const listeners = new Set<Listener>();

/**
 * Write the owner's state to the session, or clear it when nothing plays, and
 * tell the listeners. `at` stands in for the owner's position, right after a
 * seek.
 */
function sync(at?: number) {
  writeSession(at);
  for (const listener of listeners) listener(at);
}

function writeSession(at?: number) {
  const session = sessionOf();
  if (!session) return;
  const id = ownerId();
  const entry = id ? entries.get(id) : undefined;
  if (!id || !entry) {
    if (shownId) clear(session);
    return;
  }
  const { item, actions } = entry;

  const metadata = JSON.stringify([
    item.title,
    item.artist ?? "",
    item.album ?? "",
    item.artwork ?? "",
  ]);
  if (id !== shownId || metadata !== shownMetadata) {
    session.metadata = new MediaMetadata({
      title: item.title,
      artist: item.artist ?? "",
      album: item.album ?? "",
      artwork: item.artwork ? [{ src: item.artwork }] : [],
    });
    shownMetadata = metadata;
  }

  const handlers = ACTIONS.map((a) => !!handlerFor(id, a, actions)).join();
  if (id !== shownId || handlers !== shownHandlers) {
    for (const action of ACTIONS)
      setHandler(session, action, handlerFor(id, action, actions));
    shownHandlers = handlers;
  }
  const owned = id === shownId;
  shownId = id;

  if (!owned || item.playing !== shownPlaying)
    session.playbackState = item.playing ? "playing" : "paused";
  const duration = item.duration;
  const position = at ?? item.position();
  try {
    if (
      duration != null &&
      Number.isFinite(duration) &&
      duration > 0 &&
      position != null
    ) {
      const next = {
        duration,
        position: Math.min(duration, Math.max(0, position)),
        rate: item.playbackRate?.() ?? 1,
        at: Date.now(),
      };
      const last = shownPosition;
      // Where the OS has run the last state on to by now.
      const expected =
        last &&
        Math.min(
          last.duration,
          last.position +
            (shownPlaying ? ((next.at - last.at) / 1000) * last.rate : 0),
        );
      const stale =
        !owned ||
        at !== undefined ||
        item.playing !== shownPlaying ||
        !last ||
        last.duration !== next.duration ||
        last.rate !== next.rate ||
        Math.abs(next.position - expected!) > POSITION_DRIFT_SEC;
      if (stale) {
        session.setPositionState({
          duration: next.duration,
          position: next.position,
          playbackRate: next.rate,
        });
        shownPosition = next;
      }
    } else if (shownPosition || !owned) {
      session.setPositionState();
      shownPosition = null;
    }
  } catch {
    // A state the session rejects (a rate of 0) leaves the last one shown.
  }
  shownPlaying = item.playing;
}

/**
 * Show `item` in the OS media controls and route their buttons to `actions`.
 * Pass null while nothing is loaded. The item takes the session over each time
 * its `playing` turns true; everything else about it is re-read on every
 * render, so callers may pass fresh objects and closures.
 *
 * Returns `refresh`, which writes the position and speed again: for a player
 * whose time moves without its host rendering (a video seeked or sped up from
 * its own controls).
 */
export function useMediaSession(
  item: MediaSessionItem | null,
  actions: MediaSessionActions,
): () => void {
  const idRef = useRef<symbol | null>(null);
  idRef.current ??= Symbol("media-session");
  const claimedAt = useRef(0);
  const playing = item?.playing ?? false;

  // Declared before the registration below, so the claim is in place when
  // the same commit registers.
  useEffect(() => {
    if (playing) claimedAt.current = ++claims;
  }, [playing]);

  useEffect(() => {
    const id = idRef.current!;
    if (!item) {
      if (entries.delete(id)) sync();
      return;
    }
    entries.set(id, { claimedAt: claimedAt.current, item, actions });
    sync();
  });

  useEffect(() => {
    const id = idRef.current!;
    return () => {
      if (entries.delete(id)) sync();
    };
  }, []);

  return refresh;
}

/** Stable, and harmless from a player that does not own the session: it
 *  writes whatever the owner shows now. */
function refresh(): void {
  sync();
}

/** The player that owns the session now, or null when nothing does. */
export function mediaSessionOwner(): {
  item: MediaSessionItem;
  actions: MediaSessionActions;
} | null {
  const id = ownerId();
  const entry = id ? entries.get(id) : undefined;
  return entry ? { item: entry.item, actions: entry.actions } : null;
}

/**
 * Calls `listener` whenever the session is written: a player registered,
 * rendered, left or was seeked. Like the session's write, it runs on every
 * render of the owner, so a listener should compare before it acts. `at` is
 * the position just seeked to, which the owner may not report yet.
 */
export function subscribeMediaSession(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export type MediaSessionCommand =
  | { type: "play" | "pause" | "previous" | "next" }
  | { type: "seek"; position: number };

/** Runs a command on the owner the way the OS media controls do; one the
 *  owner does not offer does nothing. */
export function controlMediaSession(command: MediaSessionCommand): void {
  const id = ownerId();
  const entry = id ? entries.get(id) : undefined;
  if (!id || !entry) return;
  const { actions } = entry;
  switch (command.type) {
    case "play":
      return actions.play();
    case "pause":
      return actions.pause();
    case "previous":
      return actions.previous?.();
    case "next":
      return actions.next?.();
    case "seek":
      return seekEntry(id, command.position);
  }
}

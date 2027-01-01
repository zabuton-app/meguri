// Drives the playlist queue from the list the user is browsing.
//
// The list order arrives through MediaNavContext — the same context the detail
// modal uses for prev/next — so the player inherits whatever sort and filter the
// list has, works from any list (not just collections), and keeps growing past
// the loaded tail as more pages arrive.
//
// Browsing by folder, the order comes from PlaylistNavContext instead (see
// usePlaybackNav): the folder's whole subtree, not only the direct files the
// list shows. That order is fetched when the player opens, so the first seed
// may have to wait for it — and for the page holding the start item.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePlaybackNav } from "@/components/MediaNavContext";
import type { FileRow } from "@/ipc/types";
import {
  advance,
  back,
  createQueue,
  endedUnplayable,
  extend,
  poolAhead,
  queuePosition,
  queueSize,
  setRepeat as setQueueRepeat,
  setShuffle as setQueueShuffle,
  skip,
  type PlaybackQueue,
  type QueueItem,
} from "@/lib/playbackQueue";

/** How few unplayed items may be left before the next page is requested. */
const PREFETCH_THRESHOLD = 3;

export interface UsePlaybackQueueOptions {
  shuffle: boolean;
  repeat: boolean;
  /** Start on this item instead of the head of the list, playing on to the
   *  end and then wrapping round (see createQueue). Only read when the queue
   *  is first seeded. */
  startAt?: { workspaceId: string; fileId: number };
  /**
   * Pick a previous queue back up instead of building a new one. Used when the
   * player comes back from the detail view: seeding afresh would restart the
   * pass, losing the history, the shuffled order and the progress count.
   */
  restore?: PlaybackQueue;
}

export interface UsePlaybackQueueResult {
  current: QueueItem | null;
  /** The item that would play next, without advancing to it. */
  upcoming: QueueItem | null;
  /** True once playback is finished and no further pages can extend it. */
  ended: boolean;
  /** True when the pass finished without a single item having played. */
  unplayable: boolean;
  /** True while the queue is empty but pages are still loading. */
  waiting: boolean;
  position: number;
  total: number;
  next: () => void;
  prev: () => void;
  skipCurrent: () => void;
  canPrev: boolean;
  /** The queue itself, so a caller can put it aside and restore it later. */
  queue: PlaybackQueue;
}

function toQueueItems(
  rows: readonly Pick<FileRow, "id" | "workspaceId" | "kind" | "codec">[],
): QueueItem[] {
  return rows.map((row) => ({
    workspaceId: row.workspaceId,
    fileId: row.id,
    kind: row.kind,
    codec: row.codec,
  }));
}

export function usePlaybackQueue(
  options: UsePlaybackQueueOptions,
): UsePlaybackQueueResult {
  // The playlist's own order where there is one (browsing by folder, the
  // folder's whole subtree), else the list as shown.
  const nav = usePlaybackNav();
  const navItems = useMemo(() => nav?.items ?? [], [nav?.items]);
  const items = useMemo(() => toQueueItems(navItems), [navItems]);

  // The queue is seeded once and then only ever extended. Re-seeding on list
  // changes would restart playback every time a page loads.
  const seeded = useRef(false);
  const [holding, setHolding] = useState(true);
  const [queue, setQueue] = useState<PlaybackQueue>(() =>
    createQueue([], { shuffle: options.shuffle, repeat: options.repeat }),
  );

  const { shuffle, repeat, startAt, restore } = options;
  // Read through refs so seeding uses the current start item without making the
  // seeding effect re-run when the caller passes a fresh object literal.
  const startAtRef = useRef(startAt);
  const restoreRef = useRef(restore);
  const hasNextPageRef = useRef(nav?.hasNextPage ?? false);
  useEffect(() => {
    startAtRef.current = startAt;
    restoreRef.current = restore;
    hasNextPageRef.current = nav?.hasNextPage ?? false;
  });

  // One effect owns the queue's reaction to the outside world: newly loaded list
  // items and preference changes made while the player is open. The updaters are
  // all no-ops when nothing actually changed, so this settles in one pass.
  useEffect(() => {
    if (!seeded.current) {
      const previous = restoreRef.current;
      if (previous) {
        // A restored queue stands on its own: it already holds every item it
        // ever admitted, so unlike a fresh seed it does not have to wait for
        // the list to load before playback can carry on. What arrives from the
        // list is only ever appended, so the caller has to be sure it is the
        // same list the queue came from — the player checks that by naming the
        // parked file in the URL before it hands one back.
        seeded.current = true;
        setHolding(false);
        setQueue(
          setQueueRepeat(
            setQueueShuffle(extend(previous, items), shuffle),
            repeat,
          ),
        );
        return;
      }
      if (items.length === 0) return;
      // Asked to start on an item that has not loaded yet: hold the seed
      // until its page arrives (the prefetch below pulls pages meanwhile), or
      // start from the head once the order has no more pages to give.
      const start = startAtRef.current;
      const startLoaded =
        !start ||
        items.some(
          (it) =>
            it.fileId === start.fileId && it.workspaceId === start.workspaceId,
        );
      if (!startLoaded && hasNextPageRef.current) return;
      seeded.current = true;
      setHolding(false);
      setQueue(createQueue(items, { shuffle, repeat, startAt: start }));
      return;
    }
    setQueue((q) =>
      setQueueRepeat(setQueueShuffle(extend(q, items), shuffle), repeat),
    );
  }, [items, shuffle, repeat, nav?.hasNextPage]);

  // Pull the next page in before the queue runs dry, so playback never stalls
  // at the tail of what happens to be loaded. Measured up to the wrap, not
  // over the whole pool: a pass started mid-list still has the items before
  // its start to come round to, but those are not what the next page extends.
  const ahead = useMemo(() => poolAhead(queue), [queue]);
  // Also pulled while a seed is held for its start item's page.
  useEffect(() => {
    if (!nav?.hasNextPage || nav.isFetchingNextPage) return;
    if (!holding || navItems.length === 0) {
      if (ahead > PREFETCH_THRESHOLD) return;
    }
    nav.fetchNextPage();
  }, [ahead, nav, holding, navItems.length]);

  const next = useCallback(() => setQueue((q) => advance(q)), []);
  const prev = useCallback(() => setQueue((q) => back(q)), []);
  const skipCurrent = useCallback(() => setQueue((q) => skip(q)), []);

  // Not over yet while the order is still loading its first page or a seed
  // is held for its start item: an empty queue then means "wait".
  const morePending =
    (nav?.hasNextPage ?? false) ||
    (holding && (nav?.isLoading ?? false)) ||
    (holding && navItems.length > 0);
  return {
    current: queue.current,
    upcoming: queue.pool[0] ?? null,
    ended: queue.ended && !morePending,
    unplayable: endedUnplayable(queue) && !morePending,
    waiting: queue.current == null && morePending,
    position: queuePosition(queue),
    total: queueSize(queue),
    next,
    prev,
    skipCurrent,
    canPrev: queue.history.length > 0,
    queue,
  };
}

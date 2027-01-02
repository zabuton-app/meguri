import { useCallback, useEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { cn } from "@/lib/utils";
import { DISCOVER_BUTTON_ROOM } from "./discover/DiscoverButton";
import { THIN_SCROLL } from "./Frame";

/** The results panel, which is the virtualizer's scroll element. */
export const RESULTS_PANEL = cn(
  "relative min-h-0 flex-1 overflow-y-auto",
  THIN_SCROLL,
);

/** How close to the last row the next page is asked for. */
const END_ROWS = 5;

/**
 * The scrolling shared by the list and the grid: fixed-height rows in the
 * results panel, the next page near the end, and back to the top for a new
 * query.
 */
export function useResultsVirtualizer({
  count,
  rowHeight,
  onEndReached,
  resetKey,
}: {
  /** Rows, or rows for the scroll element's inner width. */
  count: number | ((width: number) => number);
  /** Row height for the scroll element's inner width. */
  rowHeight: (width: number) => number;
  onEndReached: () => void;
  resetKey: string;
}) {
  const scrollEl = useRef<HTMLElement | null>(null);
  const scrollRef = useCallback((el: HTMLElement | null) => {
    scrollEl.current = el;
  }, []);
  // A scroll element can report 0 wide, as on its first layout. Rows sized
  // for that would shrink the list, and the browser would clamp the scroll
  // position the page is meant to keep, so the last width above 0 is kept.
  const lastWidth = useRef(0);
  // The width the rows were last sized for, for a grid that fits its columns
  // to it: the count and the row heights then agree.
  const [width, setWidth] = useState(0);
  const rows = typeof count === "function" ? count(width) : count;
  const virtualizer = useVirtualizer({
    paddingEnd: DISCOVER_BUTTON_ROOM,
    count: rows,
    getScrollElement: () => scrollEl.current,
    estimateSize: () => {
      const w = scrollEl.current?.clientWidth ?? 0;
      if (w > 0) lastWidth.current = w;
      return rowHeight(lastWidth.current);
    },
    overscan: 6,
  });

  // estimateSize is not part of the cached layout, so a new width (the grid's
  // square tiles) needs the rows measured again.
  const rectWidth = virtualizer.scrollRect?.width ?? 0;
  useEffect(() => {
    if (rectWidth <= 0) return;
    const w = scrollEl.current?.clientWidth ?? 0;
    if (w > 0) lastWidth.current = w;
    setWidth(lastWidth.current);
    virtualizer.measure();
  }, [virtualizer, rectWidth]);

  const items = virtualizer.getVirtualItems();
  const last = items.length > 0 ? items[items.length - 1].index : -1;
  useEffect(() => {
    if (last >= 0 && last >= rows - 1 - END_ROWS) onEndReached();
  }, [last, rows, onEndReached]);

  useEffect(() => {
    virtualizer.scrollToOffset(0);
  }, [virtualizer, resetKey]);

  return { scrollRef, virtualizer, items, width };
}

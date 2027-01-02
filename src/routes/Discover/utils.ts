import type { QueryClient } from "@tanstack/react-query";
import type { FileRow, SearchQuery } from "@/ipc/types";
import {
  DISCOVER_ORDERS,
  DISCOVER_SHOWN_MAX,
  type DiscoverOrder,
} from "@shared/discover";
import { HOME_ID } from "@shared/workspaceIds";

export const QUEUE_SIZE = 20;
export const DISCOVER_FILTER_PARAM = "filter";

export function parseDiscoverFilter(raw: string | null): SearchQuery {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as SearchQuery;
    const filter = { ...parsed };
    delete filter.cursor;
    delete filter.limit;
    delete filter.sort;
    delete filter.sortDir;
    return filter;
  } catch {
    return {};
  }
}

type ShownRef = { workspaceId: string; fileId: number };

// Files whose slide was shown this session, oldest first (#770). Discovery
// makes them less likely next time. Module-level, so it lasts until the app
// restarts and needs no storage.
const shown = new Map<string, ShownRef>();

export function markShown(file: Pick<FileRow, "id" | "workspaceId">): void {
  const key = `${file.workspaceId}:${file.id}`;
  shown.delete(key);
  shown.set(key, { workspaceId: file.workspaceId, fileId: file.id });
  if (shown.size > DISCOVER_SHOWN_MAX) {
    shown.delete(shown.keys().next().value!);
  }
}

export function shownThisSession(): ShownRef[] {
  return [...shown.values()];
}

export function resetShownForTest(): void {
  shown.clear();
}

// Discovery's order (forgotten first, or plain random), remembered across
// restarts. Read where it is used rather than held in state, so the pet's
// "Bring me something" follows a change made in Discovery right away.
export const DISCOVER_ORDER_KEY = "meguri.discover.order";

export function parseDiscoverOrder(raw: string | null): DiscoverOrder {
  return DISCOVER_ORDERS.find((o) => o === raw) ?? "forgotten";
}

/** The cache entry of a queue. */
export const discoverQueueKey = (
  workspaceId: string,
  filter: SearchQuery,
  order: DiscoverOrder,
) => ["files_random", workspaceId, filter, order] as const;

// Where the queue was left, so returning from the detail page resumes there.
// Module-level (not state) because Discovery unmounts while the detail is open.
export const queuePosition: {
  saved: { wsId: string; filterKey: string; index: number } | null;
} = { saved: null };

// The order Discovery opens in when it continues Home's suggestions, whatever
// order was picked there. Module-level for the same reason; any other way into
// Discovery clears it.
let fromHome: DiscoverOrder | null = null;

export const homeOrder = (): DiscoverOrder | null => fromHome;

export function clearHomeOrder(): void {
  fromHome = null;
}

/** Make Home's suggestions Discovery's queue, from the first. */
export function openFromHome(qc: QueryClient, files: FileRow[]): void {
  fromHome = "forgotten";
  queuePosition.saved = null;
  qc.setQueryData(discoverQueueKey(HOME_ID, {}, fromHome), files);
}

export function readDiscoverOrder(): DiscoverOrder {
  try {
    return parseDiscoverOrder(localStorage.getItem(DISCOVER_ORDER_KEY));
  } catch {
    return "forgotten";
  }
}

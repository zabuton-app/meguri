import type { SearchQuery } from "@/ipc/types";

/**
 * The conditions On this day opens the list with (#694): only that filter,
 * newest capture first, in the folder the list is in. Like a saved search it
 * replaces the other conditions; like a recent one it keeps the place.
 */
export function onThisDayFilter(current: SearchQuery): SearchQuery {
  const next: SearchQuery = {
    onThisDay: true,
    sort: "captured",
    sortDir: "desc",
  };
  if (current.folder) next.folder = current.folder;
  return next;
}

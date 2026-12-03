import type { FileRow, SearchQuery } from "@/ipc/types";
import { DISCOVER_SHOWN_MAX } from "@shared/discover";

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

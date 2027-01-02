// The files of one of Home's modules. Mounted only while Home is the active
// workspace: main runs a search over whatever is active.
import { useMemo } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { api } from "@/ipc/client";
import type { FileRow, SearchQuery } from "@/ipc/types";
import { filesSearchKey } from "@/hooks/useFilesSearch";
import { shownThisSession } from "@/routes/Discover/utils";
import { HOME_ID } from "@shared/workspaceIds";
import {
  HOME_QUERY_LIMIT,
  QUERY_FILTERS,
  SUGGESTIONS_KEY,
  type HomeQueryId,
} from "./modules";

export interface ModuleFiles {
  files: FileRow[];
  /** Nothing to show yet: the first answer is on its way. */
  loading: boolean;
  /** Why it could not be loaded; null while it can. */
  error: unknown;
  /** Load again: a retry, or a new draw of the suggestions. */
  reload: () => void;
  reloading: boolean;
}

const NONE: FileRow[] = [];

export function useModuleFiles(query: HomeQueryId): ModuleFiles {
  const filter = QUERY_FILTERS[query];
  const search = useModuleSearch(filter);
  const suggestions = useSuggestions(filter === null);
  const source = filter ? search : suggestions;
  const rows = source.data;

  // A removed workspace's files would stay among the suggestions, which are
  // not drawn again by themselves.
  const { data: list } = useQuery({
    queryKey: ["workspaces_list"],
    queryFn: () => api.workspacesList(),
  });
  const files = useMemo(() => {
    if (!rows) return NONE;
    const known = list && new Set(list.workspaces.map((w) => w.id));
    return rows.filter(
      (f) =>
        (!known || known.has(f.workspaceId)) &&
        // The sort puts files never opened last, rather than leaving them out.
        (query !== "opened" || f.lastAccessedAt != null),
    );
  }, [rows, list, query]);

  return {
    files,
    loading: source.isLoading,
    error: rows ? null : source.error,
    reload: () => void source.refetch(),
    reloading: source.isFetching,
  };
}

/**
 * One page of a search. An infinite query all the same: every cached
 * "files_search" has that shape, which the cache helpers patch (queryCache.ts).
 */
function useModuleSearch(filter: SearchQuery | null) {
  const query = { ...filter, limit: HOME_QUERY_LIMIT };
  return useInfiniteQuery({
    queryKey: filesSearchKey(HOME_ID, query),
    queryFn: () => api.filesSearch(query),
    enabled: filter !== null,
    initialPageParam: undefined,
    getNextPageParam: () => undefined,
    select: (data) => data.pages.flatMap((p) => p.items),
  });
}

/**
 * Discovery's "Forgotten first" draw, kept for the run of the app so that what
 * caught the eye stays put. Once there are files the query is disabled: an
 * invalidation (a bulk edit, a scan, a deletion) passes a disabled query over,
 * while refetch() still draws again. An empty draw stays enabled, so the
 * suggestions fill once a first scan has found something.
 */
export function useSuggestions(wanted: boolean) {
  return useQuery({
    queryKey: SUGGESTIONS_KEY,
    queryFn: () =>
      api.filesRandom(
        { limit: HOME_QUERY_LIMIT },
        shownThisSession(),
        "forgotten",
      ),
    enabled: (q) => wanted && !q.state.data?.length,
    staleTime: Infinity,
    gcTime: Infinity,
  });
}

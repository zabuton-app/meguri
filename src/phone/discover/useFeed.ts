// The files of the phone's Discovery: drawn in batches, each added below the
// last. Only a small library ends; a larger one goes on, with repeats once
// little of it is left.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { DiscoverOrder } from "@shared/discover";
import { api } from "@/ipc/client";
import type { FileRow, SearchQuery } from "@/ipc/types";
import { mediaSortId } from "@/lib/mediaSortId";
import {
  QUEUE_SIZE,
  discoverQueueKey,
  shownThisSession,
} from "@/routes/Discover/utils";

const NONE: FileRow[] = [];

export function useFeed(
  workspaceId: string,
  filter: SearchQuery,
  order: DiscoverOrder,
) {
  const qc = useQueryClient();
  const draw = () =>
    api.filesRandom(
      { ...filter, limit: QUEUE_SIZE },
      shownThisSession(),
      order,
    );
  // A plain list under "files_random", as the desktop's queue: that is the
  // shape the cache helpers patch when a favorite or a rating is changed.
  const key = discoverQueueKey(workspaceId, filter, order);
  const first = useQuery({
    queryKey: key,
    queryFn: draw,
    // Not drawn again by an invalidation, which would swap the files under the
    // finger; and not kept once closed, so that it opens on something new.
    enabled: (q) => !q.state.data?.length,
    staleTime: Infinity,
    gcTime: 0,
  });
  const more = useMutation({
    mutationFn: async () => {
      const drawn = await draw();
      const known = new Set(qc.getQueryData<FileRow[]>(key)?.map(mediaSortId));
      const fresh = drawn.filter((f) => !known.has(mediaSortId(f)));
      // Fewer than asked for is all there is. A full draw without anything new
      // is only bad luck: files not shown yet may be left.
      const all = drawn.length < QUEUE_SIZE;
      return { all, files: fresh.length > 0 || all ? fresh : drawn };
    },
    onSuccess: (next) =>
      qc.setQueryData<FileRow[]>(key, (old) => old && [...old, ...next.files]),
  });
  const files = first.data ?? NONE;
  return {
    files,
    first,
    more,
    /** All there is has been dealt. */
    ended: files.length < QUEUE_SIZE || more.data?.all === true,
  };
}

import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { events } from "@/ipc/client";
import {
  invalidateInProgressSearches,
  invalidatePlayedSearches,
  invalidateSearchesReading,
  syncFileRowAcrossCaches,
} from "@/lib/queryCache";

/** Shows what a phone changed or recorded (a favorite, a rating, a play): in
 *  what is already loaded, and in the lists the file may now belong to. */
export function useFileMetaSync(): void {
  const qc = useQueryClient();
  useEffect(
    () =>
      // Only the fields that changed are in the event, and so in the patch.
      events.onFileMetaChanged(({ workspaceId, id, ...patch }) => {
        syncFileRowAcrossCaches(qc, workspaceId, id, patch);
        invalidateSearchesReading(qc, patch);
        const opened = patch.lastAccessedAt !== undefined;
        const moved = patch.resumePosition !== undefined;
        if (opened) invalidatePlayedSearches(qc);
        if (moved) invalidateInProgressSearches(qc);
        if (opened || moved)
          // Both show when a file was opened and how far it got.
          for (const name of ["history_list", "duplicates_list"])
            void qc.invalidateQueries({ queryKey: [name] });
      }),
    [qc],
  );
}

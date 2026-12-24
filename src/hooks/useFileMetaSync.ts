import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { events } from "@/ipc/client";
import { syncFileRowAcrossCaches } from "@/lib/queryCache";

/** Shows a favorite or rating changed from a phone in what is already loaded. */
export function useFileMetaSync(): void {
  const qc = useQueryClient();
  useEffect(
    () =>
      // Only the fields that changed are in the event, and so in the patch.
      events.onFileMetaChanged(({ workspaceId, id, ...patch }) =>
        syncFileRowAcrossCaches(qc, workspaceId, id, patch),
      ),
    [qc],
  );
}

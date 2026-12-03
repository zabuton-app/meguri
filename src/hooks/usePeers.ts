import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, events } from "@/ipc/client";

/** The paired PCs and their status. Main announces changes; the active
 *  remote workspace lives in app_status, so that is refreshed too. */
export function usePeers() {
  const qc = useQueryClient();
  useEffect(
    () =>
      events.onPeersChanged(() => {
        void qc.invalidateQueries({ queryKey: ["peers"] });
        void qc.invalidateQueries({ queryKey: ["app_status"] });
      }),
    [qc],
  );
  return useQuery({ queryKey: ["peers"], queryFn: api.peersGet });
}

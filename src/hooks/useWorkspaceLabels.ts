import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { remoteWorkspaceId } from "@shared/workspaceIds";
import { api } from "@/ipc/client";
import { usePeers } from "@/hooks/usePeers";
import { useI18n } from "@/i18n/I18nProvider";

/** Workspace ID → label, for rows that carry only a workspace ID. Peer
 *  workspaces read "<host> › <workspace>". */
export function useWorkspaceLabels(): Map<string, string> {
  const { t } = useI18n();
  const wsList = useQuery({
    queryKey: ["workspaces_list"],
    queryFn: api.workspacesList,
  });
  const peers = usePeers();
  return useMemo(() => {
    const map = new Map<string, string>();
    for (const w of wsList.data?.workspaces ?? []) map.set(w.id, w.label);
    for (const p of peers.data?.peers ?? []) {
      for (const w of p.workspaces) {
        map.set(remoteWorkspaceId(p.id, w.id), `${p.name} › ${w.name}`);
      }
      if (p.allId) map.set(p.allId, `${p.name} › ${t("workspace.all")}`);
    }
    return map;
  }, [wsList.data, peers.data, t]);
}

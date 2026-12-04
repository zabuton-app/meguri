// The paired PCs in the rail, after the local workspaces: one group per PC
// (see PeerRailGroupView). Nothing here edits the PC's workspaces or
// collections; the pill's menu only removes the PC from this one.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useConfirm } from "@/components/ConfirmDialog";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { PeerRailGroupView } from "@/components/PeerRailGroupView";
import { useActiveRemote } from "@/hooks/useActiveRemote";
import { useAppStatus } from "@/hooks/useAppStatus";
import { usePeers } from "@/hooks/usePeers";
import { useI18n } from "@/i18n/I18nProvider";
import { api } from "@/ipc/client";
import type { PeersState, PeerView } from "@shared/ipc/schema";

const QUERY_KEY = ["peers"];

/** All the paired PCs' groups, while connecting to them is switched on. */
export function PeerRailGroups({ onOpen }: { onOpen: (id: string) => void }) {
  const qc = useQueryClient();
  const peers = usePeers().data;
  const remote = useActiveRemote();
  const workspaceId = useAppStatus().data?.workspaceId ?? null;
  const activeId = remote ? workspaceId : null;

  const onSuccess = (next: PeersState) => qc.setQueryData(QUERY_KEY, next);
  const setCollapsed = useMutation({
    mutationFn: ({ id, collapsed }: { id: string; collapsed: boolean }) =>
      api.peerSetCollapsed(id, collapsed),
    onSuccess,
  });
  const check = useMutation({ mutationFn: api.peerCheck, onSuccess });

  if (!peers?.enabled) return null;
  return peers.peers.map((peer) => (
    <PeerRailGroup
      key={peer.id}
      peer={peer}
      activeId={activeId}
      onOpen={onOpen}
      onToggle={() => {
        setCollapsed.mutate({ id: peer.id, collapsed: !peer.collapsed });
        // Expanding is the moment someone wants that PC: look again rather
        // than wait for the next round of checks.
        if (peer.collapsed && peer.status === "offline") check.mutate(peer.id);
      }}
    />
  ));
}

export function PeerRailGroup({
  peer,
  activeId,
  onOpen,
  onToggle,
}: {
  peer: PeerView;
  activeId: string | null;
  onOpen: (id: string) => void;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const remove = useMutation({
    mutationFn: api.peerRemove,
    onSuccess: (next: PeersState) => qc.setQueryData(QUERY_KEY, next),
  });
  const askRemove = async () => {
    const ok = await confirm({
      title: t("settings.peerRemoveTitle"),
      message: t("settings.peerRemoveMessage", { name: peer.name }),
      confirmText: t("settings.peerRemove"),
      destructive: true,
    });
    if (ok) remove.mutate(peer.id);
  };

  return (
    <PeerRailGroupView
      peer={peer}
      activeId={activeId}
      onOpen={onOpen}
      onToggle={onToggle}
      pillWrapper={(pill) => (
        <ContextMenu>
          <ContextMenuTrigger asChild>{pill}</ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem
              onSelect={() => {
                // After the menu has closed, as CollectionButton's edit: a
                // dialog opened from onSelect can leave the window unclickable.
                setTimeout(() => void askRemove(), 0);
              }}
            >
              <Trash2 />
              {t("workspace.peerRemove")}
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      )}
    />
  );
}

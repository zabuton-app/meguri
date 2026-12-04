// The paired PCs in the rail, after the local workspaces: one group per PC,
// a rounded fill a step lighter than the rail holding a pill (caret,
// initials, status dot) and, unless collapsed, the PC's All, its shared
// workspaces and its collections (Watch Later first, as in the local rail) as
// tiles slightly smaller than local ones. Nothing here edits the PC's
// workspaces or collections; the pill's menu only removes the PC from this one.
import type { ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Folder,
  Layers,
  Trash2,
} from "lucide-react";
import { useConfirm } from "@/components/ConfirmDialog";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { TILE, TILE_IDLE, TILE_SELECTED } from "@/components/railTiles";
import { useActiveRemote } from "@/hooks/useActiveRemote";
import { useAppStatus } from "@/hooks/useAppStatus";
import { usePeers } from "@/hooks/usePeers";
import { useI18n, type TFunc } from "@/i18n/I18nProvider";
import { api } from "@/ipc/client";
import {
  PEER_TONE_DOT,
  peerInitials,
  peerStatusTone,
  remoteCollectionId,
} from "@/lib/remote";
import { cn } from "@/lib/utils";
import type { PeersState, PeerStatus, PeerView } from "@shared/ipc/schema";
import { WATCH_LATER_ID } from "@shared/workspaceIds";

const QUERY_KEY = ["peers"];

/** 40 px instead of the local 44, so the group's fill fits the rail. The
 *  selection bar moves out by the fill's inset to stay at the rail's edge. */
const PEER_TILE = cn(TILE, "size-10 text-xs font-semibold");
const PEER_TILE_SELECTED = cn(TILE_SELECTED, "before:-left-3");

function statusText(t: TFunc, status: PeerStatus): string {
  switch (status) {
    case "online":
      return t("workspace.peerOnline");
    case "offline":
      return t("workspace.peerOffline");
    case "checking":
      return t("settings.peerChecking");
    case "unauthorized":
      return t("settings.peerUnauthorized");
    case "cert_changed":
      return t("settings.peerCertChanged");
    case "host_old":
      return t("settings.peerHostOld");
    case "client_old":
      return t("settings.peerClientOld");
  }
}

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

  const tone = peerStatusTone(peer.status);
  // Offline is the one state that may pass on its own, so it is a ring
  // rather than a fill; the others need the user, or are fine.
  const dot = tone === "offline" ? "border border-warn" : PEER_TONE_DOT[tone];
  // Still clickable: opening an offline PC's workspace explains the state.
  const dim = peer.status === "offline" && "opacity-60";
  const title = `${peer.name}\n${statusText(t, peer.status)} · ${t(
    "workspace.peerShared",
    { count: peer.workspaces.length },
  )}`;
  const Caret = peer.collapsed ? ChevronRight : ChevronDown;
  const isWatchLater = (id: string) =>
    remoteCollectionId(id) === WATCH_LATER_ID;
  const collections = [
    ...peer.collections.filter((c) => isWatchLater(c.id)),
    ...peer.collections.filter((c) => !isWatchLater(c.id)),
  ];

  const tile = (
    id: string,
    label: string,
    content: ReactNode,
    tooltip = label,
  ) => {
    const selected = id === activeId;
    return (
      <button
        key={id}
        type="button"
        onClick={() => {
          if (!selected) onOpen(id);
        }}
        title={tooltip}
        aria-label={label}
        aria-current={selected || undefined}
        className={cn(
          PEER_TILE,
          selected ? PEER_TILE_SELECTED : TILE_IDLE,
          dim,
        )}
      >
        {content}
      </button>
    );
  };

  return (
    <div
      data-peer-group={peer.id}
      className="flex w-13.5 shrink-0 flex-col items-center gap-1.5 rounded-window bg-fg/5 py-1.5"
    >
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <button
            type="button"
            onClick={onToggle}
            title={title}
            aria-label={peer.name}
            aria-expanded={!peer.collapsed}
            className={cn(
              "flex h-6 w-11.5 items-center justify-center gap-0.5 rounded-full bg-fg/10 text-2xs font-bold text-fg transition hover:bg-fg/15",
              dim,
            )}
          >
            <Caret className="size-2.5 shrink-0" strokeWidth={3} />
            {peerInitials(peer.name)}
            <span
              data-tone={tone}
              className={cn("ml-px size-1.5 shrink-0 rounded-full", dot)}
            />
          </button>
        </ContextMenuTrigger>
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
      {!peer.collapsed && (
        <>
          {peer.allId &&
            tile(
              peer.allId,
              t("workspace.peerAll", { name: peer.name }),
              <Layers className="size-4.5" />,
            )}
          {peer.workspaces.map((w) =>
            tile(
              w.id,
              w.name,
              w.emoji ? (
                <span className="text-lg leading-none">{w.emoji}</span>
              ) : (
                peerInitials(w.name)
              ),
            ),
          )}
          {collections.map((c) => {
            const watchLater = isWatchLater(c.id);
            // Watch Later's name is stored in English: shown in the UI's language.
            const label = watchLater ? t("watchLater.name") : c.name;
            const Icon = watchLater ? Clock : Folder;
            return tile(
              c.id,
              label,
              c.emoji ? (
                <span className="text-lg leading-none">{c.emoji}</span>
              ) : (
                <Icon
                  className={cn(
                    "size-4.5",
                    c.id === activeId && "fill-current",
                  )}
                />
              ),
              `${label} (${c.count})`,
            );
          })}
        </>
      )}
    </div>
  );
}

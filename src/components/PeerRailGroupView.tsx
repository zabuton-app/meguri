// The presentation of one paired PC's group in the rail: a rounded fill a
// step lighter than the rail holding a pill (caret, initials, status dot)
// and, unless collapsed, the PC's All, its shared workspaces and its
// collections (Watch Later first, as in the local rail) as tiles slightly
// smaller than local ones. Pure view: the desktop and the phone page each
// bring their own data, and the desktop wraps the pill in its remove menu.
import type { ReactNode } from "react";
import { ChevronDown, ChevronRight, Clock, Folder, Layers } from "lucide-react";
import { TILE, TILE_IDLE, TILE_SELECTED } from "@/components/railTiles";
import { useI18n, type TFunc } from "@/i18n/I18nProvider";
import {
  PEER_TONE_DOT,
  peerInitials,
  peerStatusTone,
  remoteCollectionId,
} from "@/lib/remote";
import { cn } from "@/lib/utils";
import type { PeerStatus, SharedPeer } from "@shared/ipc/schema";
import { WATCH_LATER_ID } from "@shared/workspaceIds";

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

export function PeerRailGroupView({
  peer,
  activeId,
  onOpen,
  onToggle,
  pillWrapper,
}: {
  peer: SharedPeer & { collapsed: boolean };
  activeId: string | null;
  onOpen: (id: string) => void;
  onToggle: () => void;
  /** Wraps the pill, e.g. in the desktop's context menu. */
  pillWrapper?: (pill: ReactNode) => ReactNode;
}) {
  const { t } = useI18n();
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

  const pillEl = (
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
  );

  return (
    <div
      data-peer-group={peer.id}
      className="flex w-13.5 shrink-0 flex-col items-center gap-1.5 rounded-window bg-fg/5 py-1.5"
    >
      {pillWrapper ? pillWrapper(pillEl) : pillEl}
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

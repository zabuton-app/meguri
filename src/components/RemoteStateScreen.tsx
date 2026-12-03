// What a paired PC's workspace shows, in place of the library, while that PC
// can't be used: why, and the next step. The gate puts it there and, once the
// PC answers again, takes it away and refetches the workspace, so no reload
// is needed.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { CircleAlert, CircleArrowUp, CircleX, ShieldAlert } from "lucide-react";
import type { AppStatus, PeersState, PeerView } from "@shared/ipc/schema";
import { useConfirm } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { useActiveRemote } from "@/hooks/useActiveRemote";
import { usePeers } from "@/hooks/usePeers";
import { useI18n } from "@/i18n/I18nProvider";
import { api } from "@/ipc/client";
import { PEER_TONE_TEXT, peerStatusTone } from "@/lib/remote";
import { invalidateWorkspaceScoped } from "@/lib/workspaceScope";
import { AddPcDialog } from "@/routes/Settings/AddPcDialog";

type Remote = NonNullable<AppStatus["remote"]>;

/** Whether the PC's state keeps the workspace's content from showing. While
 *  it is being checked the content shows: it is most likely fine. */
function blocksContent(remote: Remote): boolean {
  if (remote.status === "online") return !remote.shared;
  return remote.status !== "checking";
}

export function RemoteStateScreen({
  remote,
  peer,
}: {
  remote: Remote;
  /** The stored PC, for when it last answered (absent until loaded). */
  peer: PeerView | undefined;
}) {
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const [pairing, setPairing] = useState(false);
  const host = remote.host;
  const onSuccess = (next: PeersState) => qc.setQueryData(["peers"], next);
  const check = useMutation({ mutationFn: api.peerCheck, onSuccess });
  const remove = useMutation({ mutationFn: api.peerRemove, onSuccess });
  const open = useMutation({
    mutationFn: (id: string) => api.workspaceSwitch(id),
    onSuccess: () => invalidateWorkspaceScoped(qc),
  });
  // As in the Other PCs settings.
  const dateFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(lang, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    [lang],
  );

  const askRemove = async () => {
    const ok = await confirm({
      title: t("settings.peerRemoveTitle"),
      message: t("settings.peerRemoveMessage", { name: host }),
      confirmText: t("settings.peerRemove"),
      destructive: true,
    });
    if (ok) remove.mutate(remote.peerId);
  };

  // Offline leads with it; elsewhere it is the lesser step.
  const tryAgain = (variant: "default" | "outline") => (
    <Button
      variant={variant}
      disabled={check.isPending}
      onClick={() => check.mutate(remote.peerId)}
    >
      {t("common.retry")}
    </Button>
  );
  const pairAgain = (variant: "default" | "outline") => (
    <Button variant={variant} onClick={() => setPairing(true)}>
      {t("settings.peerPairAgain")}
    </Button>
  );
  const removeThis = (
    <Button
      variant="outline"
      disabled={remove.isPending}
      onClick={() => void askRemove()}
    >
      {t("workspace.peerRemove")}
    </Button>
  );

  let Icon = CircleAlert;
  let title: string;
  let body: string;
  let actions: ReactNode;
  let foot: string | null = null;
  // Online but this workspace is gone: the PC still shares what the rail
  // shows under it, so those are offered here too.
  const unshared = remote.status === "online" && !remote.shared;
  const others = peer
    ? [
        ...(peer.allId
          ? [{ id: peer.allId, name: t("workspace.peerAll", { name: host }) }]
          : []),
        ...peer.workspaces,
      ]
    : [];
  switch (unshared ? "unshared" : remote.status) {
    case "unshared":
      title = t("peerState.unsharedTitle", { host });
      // Until the stored PC is loaded, what it still shares is not known:
      // no "shares nothing", and no Remove beside it.
      body = !peer
        ? ""
        : others.length > 0
          ? t("peerState.unsharedBody", { host })
          : t("peerState.unsharedNone", { host });
      actions = !peer
        ? null
        : others.length > 0
          ? others.map((w) => (
              <Button
                key={w.id}
                variant="outline"
                disabled={open.isPending}
                onClick={() => open.mutate(w.id)}
              >
                {w.name}
              </Button>
            ))
          : removeThis;
      break;
    case "unauthorized":
      Icon = CircleX;
      title = t("peerState.unauthorizedTitle", { host });
      body = t("peerState.unauthorizedBody", { host });
      actions = (
        <>
          {pairAgain("default")}
          {removeThis}
        </>
      );
      break;
    case "cert_changed":
      Icon = ShieldAlert;
      title = t("peerState.certChangedTitle", { host });
      body = t("peerState.certChangedBody", { host });
      actions = (
        <>
          {pairAgain("default")}
          {removeThis}
        </>
      );
      break;
    case "host_old":
      Icon = CircleArrowUp;
      title = t("peerState.hostOldTitle", { host });
      body = t("peerState.hostOldBody", { host });
      actions = tryAgain("outline");
      break;
    case "client_old":
      Icon = CircleArrowUp;
      title = t("peerState.clientOldTitle");
      body = t("peerState.clientOldBody", { host });
      actions = (
        <Button onClick={() => void navigate("/settings?tab=app")}>
          {t("peerState.checkUpdates")}
        </Button>
      );
      break;
    default:
      // Offline, and the statuses that never reach here (the gate shows the
      // content for them).
      title = t("peerState.offlineTitle", { host });
      body = t("peerState.offlineBody", { host });
      actions = (
        <>
          {tryAgain("default")}
          {pairAgain("outline")}
        </>
      );
      foot =
        peer?.lastConnectedAt == null
          ? t("settings.peerOfflineNever")
          : t("settings.peerOffline", {
              date: dateFormat.format(peer.lastConnectedAt * 1000),
            });
  }

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <Icon
        aria-hidden
        className={`size-10 ${PEER_TONE_TEXT[unshared ? "offline" : peerStatusTone(remote.status)]}`}
      />
      <h2 className="text-base font-semibold text-bright-fg">{title}</h2>
      {body && <p className="max-w-md text-xs text-muted">{body}</p>}
      {remote.status === "offline" && (
        <p className="max-w-md text-xs text-muted">
          {t("peerState.offlineMoved", { host })}
        </p>
      )}
      <div className="mt-1 flex max-w-md flex-wrap justify-center gap-2">
        {actions}
      </div>
      {foot && <p className="text-2xs text-muted">{foot}</p>}
      <AddPcDialog
        open={pairing}
        onOpenChange={setPairing}
        replaceId={remote.peerId}
      />
    </div>
  );
}

/**
 * The library content, or the state screen while the active paired PC can't
 * be used. `quiet` draws nothing instead: for a page that opens over the
 * list (History, Tags…), whose list already shows the screen.
 */
export function RemoteStateGate({
  children,
  quiet = false,
}: {
  children: ReactNode;
  quiet?: boolean;
}) {
  const remote = useActiveRemote();
  const qc = useQueryClient();
  const blocked = !!remote && blocksContent(remote);

  // What was asked while the PC was away failed, so once it answers the
  // workspace is fetched again. One gate does this, not each quiet one.
  const wasBlocked = useRef(false);
  useEffect(() => {
    if (quiet) return;
    if (blocked) wasBlocked.current = true;
    else if (remote?.status === "online" && wasBlocked.current) {
      wasBlocked.current = false;
      void invalidateWorkspaceScoped(qc);
      void qc.invalidateQueries({ queryKey: ["workspace_stats"] });
    } else if (!remote) wasBlocked.current = false;
  }, [quiet, blocked, remote, qc]);

  if (!remote || !blocked) return children;
  if (quiet) return null;
  return <StoredPeerScreen remote={remote} />;
}

/** The screen with the stored PC looked up. Kept apart from the gate so the
 *  peers are read only while the screen shows. */
function StoredPeerScreen({ remote }: { remote: Remote }) {
  const peers = usePeers();
  return (
    <RemoteStateScreen
      remote={remote}
      peer={peers.data?.peers.find((p) => p.id === remote.peerId)}
    />
  );
}

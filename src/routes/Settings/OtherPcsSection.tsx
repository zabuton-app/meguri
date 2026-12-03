// Settings: other PCs. The switch for connecting to them (separate from
// remote access, which is about being connected to), the paired hosts with
// their status, and "Add a PC". The list follows main through usePeers.
import { useCallback, useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useConfirm } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { usePeers } from "@/hooks/usePeers";
import { useI18n } from "@/i18n/I18nProvider";
import { api } from "@/ipc/client";
import { peerInitials, peerStatusTone, type PeerTone } from "@/lib/remote";
import { AddPcDialog } from "./AddPcDialog";
import type { PeersState, PeerView } from "@shared/ipc/schema";

const QUERY_KEY = ["peers"];
const MAX_NAME = 64;

const TONE_TEXT: Record<PeerTone, string> = {
  ok: "text-success",
  offline: "text-warn",
  error: "text-error",
  old: "text-accent2",
  checking: "text-muted",
};
const TONE_DOT: Record<PeerTone, string> = {
  ok: "bg-success",
  offline: "bg-warn",
  error: "bg-error",
  old: "bg-accent2",
  checking: "bg-muted",
};

/** Mounted per PC (keyed), so the field starts from that PC's name. */
function RenameDialog({
  peer,
  onClose,
  onRename,
}: {
  peer: PeerView;
  onClose: () => void;
  onRename: (id: string, name: string) => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(peer.name);
  const trimmed = name.trim();
  const canSave = trimmed.length > 0 && trimmed.length <= MAX_NAME;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!canSave) return;
            onRename(peer.id, trimmed);
            onClose();
          }}
        >
          <DialogHeader className="p-5 pb-3">
            <DialogTitle className="text-base">
              {t("settings.peerRenameTitle")}
            </DialogTitle>
          </DialogHeader>
          <div className="px-5 pb-5">
            <Input
              autoFocus
              aria-label={t("settings.peerName")}
              value={name}
              maxLength={MAX_NAME}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <DialogFooter className="border-t border-border p-4">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={!canSave}>
              {t("settings.peerRenameSave")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function OtherPcsSection() {
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const state = usePeers();
  const data = state.data;
  const enabled = data?.enabled ?? false;

  const [adding, setAdding] = useState<{ replaceId?: string } | null>(null);
  const [renaming, setRenaming] = useState<PeerView | null>(null);

  // A failed change leaves the screen showing what main really has.
  const onError = useCallback(() => {
    toast.error(t("settings.peersError"));
    void qc.invalidateQueries({ queryKey: QUERY_KEY });
  }, [qc, t]);
  const onSuccess = useCallback(
    (next: PeersState) => qc.setQueryData(QUERY_KEY, next),
    [qc],
  );
  const setEnabled = useMutation({
    mutationFn: api.peersSetEnabled,
    onSuccess,
    onError,
  });
  const rename = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      api.peerRename(id, name),
    onSuccess,
    onError,
  });
  const remove = useMutation({
    mutationFn: api.peerRemove,
    onSuccess,
    onError,
  });
  const check = useMutation({ mutationFn: api.peerCheck, onSuccess, onError });

  const dateFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(lang, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    [lang],
  );

  const askRemove = useCallback(
    async (peer: PeerView) => {
      const ok = await confirm({
        title: t("settings.peerRemoveTitle"),
        message: t("settings.peerRemoveMessage", { name: peer.name }),
        confirmText: t("settings.peerRemove"),
        destructive: true,
      });
      if (ok) remove.mutate(peer.id);
    },
    [confirm, remove, t],
  );

  const statusOf = (peer: PeerView): { text: string; tone: PeerTone } => {
    const last =
      peer.lastConnectedAt === null
        ? null
        : dateFormat.format(peer.lastConnectedAt * 1000);
    // While the switch is off nothing is checked, so a status would be stale.
    if (!enabled)
      return {
        text: t("settings.peerPaused", {
          date: last ?? t("settings.remoteNever"),
        }),
        tone: "checking",
      };
    const tone = peerStatusTone(peer.status);
    switch (peer.status) {
      case "checking":
        return { text: t("settings.peerChecking"), tone };
      case "online":
        return {
          text: t("settings.peerOnline", { count: peer.workspaces.length }),
          tone,
        };
      case "offline":
        return {
          text:
            last === null
              ? t("settings.peerOfflineNever")
              : t("settings.peerOffline", { date: last }),
          tone,
        };
      case "unauthorized":
        return { text: t("settings.peerUnauthorized"), tone };
      case "cert_changed":
        return { text: t("settings.peerCertChanged"), tone };
      case "host_old":
        return { text: t("settings.peerHostOld"), tone };
      case "client_old":
        return { text: t("settings.peerClientOld"), tone };
    }
  };

  const peers = data?.peers ?? [];

  return (
    <>
      <section className="flex items-center justify-between gap-3 border-b border-border py-3">
        <div className="flex flex-col">
          <label
            htmlFor="peers-enabled"
            className="cursor-pointer text-sm font-semibold text-bright-fg"
          >
            {t("settings.peers")}
          </label>
          <span className="text-xs text-muted">{t("settings.peersDesc")}</span>
        </div>
        <Switch
          id="peers-enabled"
          checked={enabled}
          onCheckedChange={(next) => setEnabled.mutate(next)}
          disabled={!data || setEnabled.isPending}
        />
      </section>

      <section className="flex flex-col gap-2 border-b border-border py-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-semibold text-bright-fg">
            {t("settings.peersList")}
          </span>
          <Button
            size="sm"
            className="shrink-0"
            disabled={!enabled}
            onClick={() => setAdding({})}
          >
            {t("settings.peersAdd")}
          </Button>
        </div>
        {data && peers.length === 0 && (
          <span className="text-xs text-muted">{t("settings.peersNone")}</span>
        )}
        {peers.length > 0 && (
          <ul className="flex flex-col gap-2">
            {peers.map((p) => {
              const status = statusOf(p);
              const pairAgain =
                p.status === "unauthorized" || p.status === "cert_changed";
              return (
                <li
                  key={p.id}
                  className="flex items-center gap-3 rounded-card border border-border bg-bg px-3 py-2"
                >
                  <span
                    aria-hidden
                    className="flex h-6 min-w-9 shrink-0 items-center justify-center gap-1 rounded-full bg-overlay px-1.5 text-2xs font-bold text-fg"
                  >
                    {peerInitials(p.name)}
                    <span
                      className={`size-1.5 rounded-full ${TONE_DOT[status.tone]}`}
                    />
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm text-fg">{p.name}</span>
                    <span className={`text-xs ${TONE_TEXT[status.tone]}`}>
                      {status.text}
                    </span>
                  </div>
                  {pairAgain && (
                    <Button
                      size="compact"
                      className="shrink-0"
                      disabled={!enabled}
                      onClick={() => setAdding({ replaceId: p.id })}
                    >
                      {t("settings.peerPairAgain")}
                    </Button>
                  )}
                  {enabled && p.status === "offline" && (
                    <Button
                      variant="outline"
                      size="compact"
                      className="shrink-0"
                      disabled={check.isPending}
                      onClick={() => check.mutate(p.id)}
                    >
                      {t("settings.peerCheck")}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="compact"
                    className="shrink-0"
                    onClick={() => setRenaming(p)}
                  >
                    {t("settings.peerRename")}
                  </Button>
                  <Button
                    variant="outline"
                    size="compact"
                    className="shrink-0"
                    disabled={remove.isPending}
                    onClick={() => void askRemove(p)}
                  >
                    {t("settings.peerRemove")}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="flex flex-col gap-1.5 py-3 text-2xs text-muted">
        <span>{t("settings.peersRemoveNote")}</span>
        {data && !data.encrypted && (
          <span className="text-warn">{t("settings.peersUnencrypted")}</span>
        )}
      </div>

      <AddPcDialog
        open={adding !== null}
        onOpenChange={(open) => {
          if (!open) setAdding(null);
        }}
        replaceId={adding?.replaceId}
      />
      {renaming && (
        <RenameDialog
          key={renaming.id}
          peer={renaming}
          onClose={() => setRenaming(null)}
          onRename={(id, name) => rename.mutate({ id, name })}
        />
      )}
    </>
  );
}

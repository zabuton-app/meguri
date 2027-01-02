// Settings: remote access. The switch starts the host server; below it, in
// the order people need them: connecting a phone, what is shared, whether
// phones may control this PC's playback, the paired devices, and the rarely
// touched settings folded under "Advanced". The state
// comes from main and is polled, since an address can come or go (a Tailscale
// link, a cable) while the tab is open.
import { useCallback, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Monitor } from "lucide-react";
import { toast } from "sonner";
import { usePeers } from "@/hooks/usePeers";
import { useConfirm } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/i18n/I18nProvider";
import { api } from "@/ipc/client";
import { platform } from "@/lib/platform";
import { PairAnotherMeguri } from "./PairAnotherMeguri";
import { RemoteAdvanced } from "./RemoteAdvanced";
import { RemoteConnect } from "./RemoteConnect";
import { spansEveryWorkspace } from "@shared/workspaceIds";
import type { RemoteAccessState } from "@shared/ipc/schema";

const QUERY_KEY = ["remote_access"];
const POLL_MS = 5000;

/** The networks the host is reachable on, one chip each. */
function networksOf(data: RemoteAccessState): string[] {
  const bound = data.listening.filter((l) => l.error === null && l.iface);
  const out: string[] = [];
  const ts = bound.find((l) => l.tailscale);
  if (ts) {
    const name =
      data.tailscale.reason === "in-use" ? data.tailscale.name : null;
    out.push(`Tailscale · ${name ?? ts.address}`);
  }
  // One chip per address of the home network; an interface's IPv6 address
  // only when it has no IPv4 one, as for the QR codes.
  const home = bound.filter((l) => !l.tailscale);
  const withV4 = new Set(
    home.filter((l) => !l.address.includes(":")).map((l) => l.iface),
  );
  for (const l of home)
    if (!l.address.includes(":") || !withV4.has(l.iface)) out.push(l.address);
  return out;
}

export function RemoteAccessSection() {
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const state = useQuery({
    queryKey: QUERY_KEY,
    queryFn: api.remoteAccessGet,
    refetchInterval: POLL_MS,
  });
  const workspaces = useQuery({
    queryKey: ["workspaces_list"],
    queryFn: api.workspacesList,
  });
  const peers = usePeers().data;
  const data = state.data;
  const enabled = data?.enabled ?? false;

  // A failed change leaves the screen showing what main really has.
  const onError = useCallback(() => {
    toast.error(t("settings.remoteError"));
    void qc.invalidateQueries({ queryKey: QUERY_KEY });
  }, [qc, t]);
  const save = useMutation({
    mutationFn: api.remoteAccessSet,
    onSuccess: (next) => qc.setQueryData(QUERY_KEY, next),
    onError,
  });
  const check = useMutation({
    mutationFn: api.remoteTailscaleCheck,
    onSuccess: (next) => qc.setQueryData(QUERY_KEY, next),
    onError,
  });
  const revoke = useMutation({
    mutationFn: api.remoteDeviceRevoke,
    onSuccess: (next) => qc.setQueryData(QUERY_KEY, next),
    onError,
  });

  const toggleShared = useCallback(
    (id: string, on: boolean) => {
      if (!data) return;
      const rest = data.sharedWorkspaceIds.filter((x) => x !== id);
      save.mutate({ sharedWorkspaceIds: on ? [...rest, id] : rest });
    },
    [data, save],
  );

  const shareable = useMemo(
    () =>
      (workspaces.data?.workspaces ?? []).filter(
        (w) => !spansEveryWorkspace(w.id),
      ),
    [workspaces.data],
  );

  // The PCs this one is connected to; stored ones stay while the switch is off
  // but are not offered, as nothing is relayed then.
  const pcs = useMemo(
    () =>
      peers?.enabled ? peers.peers.filter((p) => p.workspaces.length > 0) : [],
    [peers],
  );

  const dateFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(lang, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    [lang],
  );

  const askRevoke = useCallback(
    async (id: string, name: string) => {
      const ok = await confirm({
        title: t("settings.remoteRevokeTitle"),
        message: t("settings.remoteRevokeMessage", { name }),
        confirmText: t("settings.remoteRevoke"),
        destructive: true,
      });
      if (ok) revoke.mutate(id);
    },
    [confirm, revoke, t],
  );

  const bound = (data?.listening ?? [])
    .filter((l) => l.error === null)
    .map((l) => l.address)
    .join(",");
  // The Tailscale name replaces its IPs while the certificate is in use, so a
  // change there asks for the codes again too.
  const tsName =
    data?.tailscale.reason === "in-use" ? data.tailscale.name : null;
  const listenerKey = `${data?.port}:${bound}:${tsName ?? ""}`;

  const disabled = !enabled || !data;
  const shareAll = data?.shareAll ?? false;
  const shareRow = (id: string, label: string, emoji: string | undefined) => (
    <label
      key={id}
      className="flex cursor-pointer items-center gap-2 text-sm text-fg"
    >
      <input
        type="checkbox"
        className="size-3.5 accent-primary"
        checked={shareAll || (data?.sharedWorkspaceIds.includes(id) ?? false)}
        disabled={disabled || save.isPending || shareAll}
        onChange={(e) => toggleShared(id, e.target.checked)}
      />
      {emoji ? `${emoji} ${label}` : label}
    </label>
  );
  const networks = data && enabled ? networksOf(data) : [];

  return (
    <>
      <section className="flex flex-col gap-2 border-b border-border py-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col">
            <label
              htmlFor="remote-access-enabled"
              className="cursor-pointer text-sm font-semibold text-bright-fg"
            >
              {t("settings.remote")}
            </label>
            <span className="text-xs text-muted">
              {t("settings.remoteDesc")}
            </span>
          </div>
          <Switch
            id="remote-access-enabled"
            checked={enabled}
            onCheckedChange={(next) => save.mutate({ enabled: next })}
            disabled={!data || save.isPending}
          />
        </div>
        {networks.length > 0 && (
          <ul
            aria-label={t("settings.remoteListening")}
            className="flex flex-wrap gap-1.5"
          >
            {networks.map((n) => (
              <li
                key={n}
                className="flex items-center gap-1.5 rounded-full bg-overlay px-2.5 py-0.5 font-mono text-xs text-fg"
              >
                <span
                  className="size-1.5 rounded-full bg-success"
                  aria-hidden
                />
                {n}
              </li>
            ))}
          </ul>
        )}
        {platform() === "win32" && (
          <span className="text-xs text-muted">
            {t("settings.remoteFirewall")}
          </span>
        )}
      </section>

      {enabled && data && (
        <RemoteConnect listenerKey={listenerKey} onPairingError={onError} />
      )}
      {enabled && data && (
        <PairAnotherMeguri listenerKey={listenerKey} onError={onError} />
      )}

      <section className="flex flex-col gap-2 border-b border-border py-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col">
            <span className="text-sm font-semibold text-bright-fg">
              {t("settings.remoteShared")}
            </span>
            <span className="text-xs text-muted">
              {t("settings.remoteSharedDesc")}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <label
              htmlFor="remote-share-all"
              className="cursor-pointer text-sm text-fg"
            >
              {t("settings.remoteShareAll")}
            </label>
            <Switch
              id="remote-share-all"
              checked={shareAll}
              onCheckedChange={(next) => save.mutate({ shareAll: next })}
              disabled={disabled || save.isPending}
            />
          </div>
        </div>
        {shareable.map((w) => shareRow(w.id, w.label, w.emoji))}
        {pcs.map((p) => (
          <div key={p.id} className="flex flex-col gap-2">
            <span className="text-xs font-semibold text-muted">{p.name}</span>
            {p.workspaces.map((w) => shareRow(w.id, w.name, w.emoji))}
          </div>
        ))}
        {shareAll && (
          <span className="text-xs text-muted">
            {t("settings.remoteShareAllDesc")}
          </span>
        )}
        <span className="text-xs text-muted">
          {t("settings.remoteCollectionsNote")}
        </span>
        {pcs.length > 0 && (
          <span className="text-xs text-muted">
            {t("settings.remotePcsNote")}
          </span>
        )}
      </section>

      <section className="flex items-center justify-between gap-3 border-b border-border py-3">
        <div className="flex flex-col">
          <label
            htmlFor="remote-playback-control"
            className="cursor-pointer text-sm font-semibold text-bright-fg"
          >
            {t("settings.remotePlayback")}
          </label>
          <span className="text-xs text-muted">
            {t("settings.remotePlaybackDesc")}
          </span>
        </div>
        <Switch
          id="remote-playback-control"
          checked={data?.playbackControl ?? false}
          onCheckedChange={(next) => save.mutate({ playbackControl: next })}
          disabled={disabled || save.isPending}
        />
      </section>

      <section className="flex flex-col gap-2 border-b border-border py-3">
        <span className="text-sm font-semibold text-bright-fg">
          {t("settings.remoteDevices")}
        </span>
        <span className="text-xs text-muted">
          {t("settings.remoteDevicesNote")}
        </span>
        {data?.devices.length === 0 && (
          <span className="text-xs text-muted">
            {t("settings.remoteNoDevices")}
          </span>
        )}
        {data?.devices.map((d) => (
          <div
            key={d.id}
            className="flex items-center justify-between gap-3 rounded-card border border-border bg-bg px-3 py-2"
          >
            <div className="flex min-w-0 flex-col">
              <span className="flex items-center gap-1.5 text-sm text-fg">
                <span className="truncate">{d.name}</span>
                {d.kind === "pc" && (
                  <span className="flex shrink-0 items-center gap-1 rounded-control border border-border px-1.5 text-[11px] text-muted">
                    <Monitor className="size-3" aria-hidden />
                    {t("settings.remotePcKind")}
                  </span>
                )}
              </span>
              <span className="text-xs text-muted">
                {d.address &&
                  `${t("settings.remoteDeviceVia", { address: d.address })} · `}
                {t("settings.remotePairedAt", {
                  date: dateFormat.format(d.createdAt * 1000),
                })}
                {" · "}
                {d.lastSeenAt !== null && d.lastAddress !== null
                  ? t("settings.remoteLastSeenFrom", {
                      address: d.lastAddress,
                      date: dateFormat.format(d.lastSeenAt * 1000),
                    })
                  : t("settings.remoteLastSeen", {
                      date:
                        d.lastSeenAt === null
                          ? t("settings.remoteNever")
                          : dateFormat.format(d.lastSeenAt * 1000),
                    })}
              </span>
            </div>
            <Button
              variant="outline"
              size="sm"
              className="shrink-0"
              // Not tied to the switch: a lost phone is revoked without
              // turning remote access on first.
              disabled={!data || revoke.isPending}
              onClick={() => void askRevoke(d.id, d.name)}
            >
              {t("settings.remoteRevoke")}
            </Button>
          </div>
        ))}
      </section>

      <RemoteAdvanced
        data={data}
        busy={save.isPending}
        checking={check.isPending}
        onSave={(patch) => save.mutate(patch)}
        onCheck={() => check.mutate()}
        format={(ms) => dateFormat.format(ms)}
      />
    </>
  );
}

// Settings: remote access. The switch starts the host server; the rest (shared
// workspaces, port, pairing, paired devices) only means something while it is
// on. The state comes from main and is polled, since an address can come or go
// (a Tailscale link, a cable) while the tab is open.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, QrCode } from "lucide-react";
import { toast } from "sonner";
import { useConfirm } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/i18n/I18nProvider";
import { api } from "@/ipc/client";
import { platform } from "@/lib/platform";
import { RemoteOpenCodes } from "./RemoteOpenCodes";
import { ALL_ID } from "@shared/workspaceIds";
import type { RemoteAccessState, RemotePairing } from "@shared/ipc/schema";

const QUERY_KEY = ["remote_access"];
const POLL_MS = 5000;
const PORT_MIN = 1024;
const PORT_MAX = 65535;
const TAILSCALE_HTTPS_DOCS = "https://tailscale.com/kb/1153/enabling-https";
// Shown for the user to run; Meguri never runs it (no sudo from the app).
const OPERATOR_COMMAND = "sudo tailscale set --operator=$USER";

function countdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const s = String(total % 60).padStart(2, "0");
  return `${Math.floor(total / 60)}:${s}`;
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

  // The text being typed; null shows the saved port, so a refetch or a
  // rejected entry needs no syncing.
  const [portDraft, setPortDraft] = useState<string | null>(null);

  const commitPort = useCallback(() => {
    if (!data) return;
    const port = Number(portDraft);
    setPortDraft(null);
    if (
      portDraft === null ||
      !Number.isInteger(port) ||
      port < PORT_MIN ||
      port > PORT_MAX ||
      port === data.port
    )
      return;
    save.mutate({ port });
  }, [data, portDraft, save]);

  const toggleShared = useCallback(
    (id: string, on: boolean) => {
      if (!data) return;
      const rest = data.sharedWorkspaceIds.filter((x) => x !== id);
      save.mutate({ sharedWorkspaceIds: on ? [...rest, id] : rest });
    },
    [data, save],
  );

  const shareable = useMemo(
    () => (workspaces.data?.workspaces ?? []).filter((w) => w.id !== ALL_ID),
    [workspaces.data],
  );

  // Pairing: the codes are held here only; they are never persisted.
  const [started, setPairing] = useState<RemotePairing | null>(null);
  const [picked, setPicked] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  // The secret is tied to the listener it was made for, so a change of switch
  // or port drops the code (set during render, not in an effect).
  const listenerKey = `${enabled}:${data?.port}`;
  const [seenKey, setSeenKey] = useState(listenerKey);
  if (seenKey !== listenerKey) {
    setSeenKey(listenerKey);
    setPairing(null);
  }
  // Expired counts as gone, which also ends the interval below.
  const pairing = started && started.expiresAt > now ? started : null;
  useEffect(() => {
    if (!pairing) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [pairing]);

  const startPairing = useCallback(() => {
    api
      .remotePairingStart()
      .then((next) => {
        // Tailscale first: it works away from home, the LAN address does not.
        const codes = [...next.codes].sort(
          (a, b) => Number(b.tailscale) - Number(a.tailscale),
        );
        setPicked(0);
        setNow(Date.now());
        setPairing({ ...next, codes });
      })
      .catch(onError);
  }, [onError]);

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
  const openKey = `${data?.port}:${bound}:${tsName ?? ""}`;

  const code = pairing?.codes[picked] ?? pairing?.codes[0];
  const disabled = !enabled || !data;
  const shareAll = data?.shareAll ?? false;

  return (
    <>
      <section className="flex flex-col gap-1 border-b border-border py-3">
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
        {platform() === "win32" && (
          <span className="text-xs text-muted">
            {t("settings.remoteFirewall")}
          </span>
        )}
      </section>

      <section className="flex flex-col gap-2 border-b border-border py-3">
        <div className="flex flex-col">
          <span className="text-sm font-semibold text-bright-fg">
            {t("settings.remoteShared")}
          </span>
          <span className="text-xs text-muted">
            {t("settings.remoteSharedDesc")}
          </span>
        </div>
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col">
            <label
              htmlFor="remote-share-all"
              className="cursor-pointer text-sm text-fg"
            >
              {t("settings.remoteShareAll")}
            </label>
            <span className="text-xs text-muted">
              {t("settings.remoteShareAllDesc")}
            </span>
          </div>
          <Switch
            id="remote-share-all"
            checked={shareAll}
            onCheckedChange={(next) => save.mutate({ shareAll: next })}
            disabled={disabled || save.isPending}
          />
        </div>
        {shareable.map((w) => (
          <label
            key={w.id}
            className="flex cursor-pointer items-center gap-2 text-sm text-fg"
          >
            <input
              type="checkbox"
              className="size-3.5 accent-primary"
              checked={
                shareAll || (data?.sharedWorkspaceIds.includes(w.id) ?? false)
              }
              disabled={disabled || save.isPending || shareAll}
              onChange={(e) => toggleShared(w.id, e.target.checked)}
            />
            {w.emoji ? `${w.emoji} ${w.label}` : w.label}
          </label>
        ))}
      </section>

      <section className="flex flex-col gap-2 border-b border-border py-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col">
            <label
              htmlFor="remote-tailscale-cert"
              className="cursor-pointer text-sm font-semibold text-bright-fg"
            >
              {t("settings.remoteTailscaleCert")}
            </label>
            <span className="text-xs text-muted">
              {t("settings.remoteTailscaleCertDesc")}
            </span>
          </div>
          {/* Not tied to the main switch: it can be set first and takes
              effect when remote access starts. */}
          <Switch
            id="remote-tailscale-cert"
            checked={data?.tailscaleCert ?? false}
            onCheckedChange={(next) => save.mutate({ tailscaleCert: next })}
            disabled={!data || save.isPending}
          />
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 gap-1 self-start px-2 text-xs"
          onClick={() => void api.openUrl(TAILSCALE_HTTPS_DOCS)}
        >
          <ExternalLink className="size-3.5" />
          {t("settings.remoteTailscaleCertHelp")}
        </Button>
        {data?.tailscaleCert && (
          <>
            <div className="flex items-start justify-between gap-3">
              <TailscaleStatus
                status={data.tailscale}
                enabled={enabled}
                format={(ms) => dateFormat.format(ms)}
              />
              <Button
                variant="outline"
                size="sm"
                className="shrink-0"
                disabled={!enabled || check.isPending}
                onClick={() => check.mutate()}
              >
                {t("settings.remoteTailscaleCheck")}
              </Button>
            </div>
            <span className="text-xs text-muted">
              {t("settings.remoteTailscaleRepair")}
            </span>
          </>
        )}
      </section>

      <section className="flex flex-col gap-2 border-b border-border py-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col">
            <label
              htmlFor="remote-access-port"
              className="text-sm font-semibold text-bright-fg"
            >
              {t("settings.remotePort")}
            </label>
            <span className="text-xs text-muted">
              {t("settings.remotePortDesc", { min: PORT_MIN, max: PORT_MAX })}
            </span>
          </div>
          <Input
            id="remote-access-port"
            type="number"
            min={PORT_MIN}
            max={PORT_MAX}
            className="w-24 font-mono"
            value={portDraft ?? String(data?.port ?? "")}
            disabled={disabled}
            onChange={(e) => setPortDraft(e.target.value)}
            onBlur={commitPort}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />
        </div>
        {enabled && (
          <ul className="flex flex-col gap-1">
            {(data?.listening ?? []).map((l) => (
              <li
                key={l.address}
                className="flex select-text items-center gap-2 font-mono text-xs"
              >
                <span className="text-fg">{l.address}</span>
                {l.error && <span className="text-error">{l.error}</span>}
              </li>
            ))}
            {data?.listening.length === 0 && (
              <li className="text-xs text-muted">
                {t("settings.remoteNoAddress")}
              </li>
            )}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3 border-b border-border py-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex flex-col">
            <span className="text-sm font-semibold text-bright-fg">
              {t("settings.remotePair")}
            </span>
            <span className="text-xs text-muted">
              {t("settings.remotePairDesc")}
            </span>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="shrink-0 gap-1.5"
            disabled={disabled}
            onClick={startPairing}
          >
            <QrCode className="size-4" />
            {t("settings.remotePair")}
          </Button>
        </div>
        {pairing && code && (
          <div className="flex flex-col items-start gap-2">
            {pairing.codes.length > 1 && (
              <Select
                value={String(picked)}
                onValueChange={(v) => setPicked(Number(v))}
              >
                <SelectTrigger
                  className="w-full"
                  aria-label={t("settings.remoteAddress")}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {pairing.codes.map((c, i) => (
                    <SelectItem key={c.address} value={String(i)}>
                      {c.tailscale ? `${c.address} (Tailscale)` : c.address}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {/* White behind the code: a QR needs a light quiet zone in dark themes. */}
            <img
              src={code.qr}
              alt={t("settings.remoteQrAlt", { address: code.address })}
              className="size-48 rounded-control bg-white p-2"
            />
            <span className="text-xs text-muted">
              {t("settings.remoteExpires", {
                time: countdown(pairing.expiresAt - now),
              })}
            </span>
            {/* A trusted certificate raises no warning, so there is no
                fingerprint to compare. */}
            {!code.trusted && (
              <>
                <span className="text-xs text-muted">
                  {t("settings.remotePairWarning")}
                </span>
                <span className="flex flex-col text-xs text-muted">
                  {t("settings.remoteFingerprint")}
                  <span className="select-text break-all font-mono text-fg">
                    {pairing.fingerprint}
                  </span>
                </span>
              </>
            )}
          </div>
        )}
      </section>

      {enabled && data && <RemoteOpenCodes listenerKey={openKey} />}

      <section className="flex flex-col gap-2 border-b border-border py-3">
        <span className="text-sm font-semibold text-bright-fg">
          {t("settings.remoteDevices")}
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
              <span className="truncate text-sm text-fg">{d.name}</span>
              <span className="text-xs text-muted">
                {t("settings.remotePairedAt", {
                  date: dateFormat.format(d.createdAt * 1000),
                })}
                {" · "}
                {t("settings.remoteLastSeen", {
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
    </>
  );
}

/** Why Tailscale's certificate is or is not in use, from main's last refresh. */
function TailscaleStatus({
  status,
  enabled,
  format,
}: {
  status: RemoteAccessState["tailscale"];
  enabled: boolean;
  format: (ms: number) => string;
}) {
  const { t } = useI18n();
  const message = status.message ?? "";
  switch (status.reason) {
    case "off":
      return null;
    case "waiting":
      return (
        <span className="text-xs text-muted">
          {t(
            enabled
              ? "settings.remoteTailscaleChecking"
              : "settings.remoteTailscaleWaiting",
          )}
        </span>
      );
    case "in-use":
      return (
        <span className="flex flex-col text-xs">
          <span className="select-text text-fg">
            {t("settings.remoteTailscaleInUse", {
              name: status.name ?? "",
              date: status.expiresAt === null ? "" : format(status.expiresAt),
            })}
          </span>
          {status.message && (
            <span className="select-text text-error">
              {t("settings.remoteTailscaleRefreshFailed", { message })}
            </span>
          )}
        </span>
      );
    case "not-found":
      return <Reason text={t("settings.remoteTailscaleNotFound")} />;
    case "not-connected":
      return <Reason text={t("settings.remoteTailscaleNotConnected")} />;
    case "https-disabled":
      return <Reason text={t("settings.remoteTailscaleHttpsDisabled")} />;
    case "not-permitted":
      return (
        <span className="flex flex-col gap-1 text-xs">
          <span className="text-error">
            {t("settings.remoteTailscaleNotPermitted")}
          </span>
          <code className="select-text break-all font-mono text-fg">
            {OPERATOR_COMMAND}
          </code>
        </span>
      );
    case "error":
      return <Reason text={t("settings.remoteTailscaleError", { message })} />;
  }
}

function Reason({ text }: { text: string }) {
  return <span className="select-text text-xs text-error">{text}</span>;
}

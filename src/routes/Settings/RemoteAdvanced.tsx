// "Advanced" under remote access: Tailscale's certificate, the port and the
// addresses the host listens on. Collapsed by default; most people never need
// them once remote access works.
import { useState } from "react";
import { ChevronRight, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/i18n/I18nProvider";
import { api } from "@/ipc/client";
import { cn } from "@/lib/utils";
import type { RemoteAccessState } from "@shared/ipc/schema";

const PORT_MIN = 1024;
const PORT_MAX = 65535;
const TAILSCALE_HTTPS_DOCS = "https://tailscale.com/kb/1153/enabling-https";
// Shown for the user to run; Meguri never runs it (no sudo from the app).
const OPERATOR_COMMAND = "sudo tailscale set --operator=$USER";

export function RemoteAdvanced({
  data,
  busy,
  checking,
  onSave,
  onCheck,
  format,
}: {
  data: RemoteAccessState | undefined;
  busy: boolean;
  checking: boolean;
  onSave: (patch: { port?: number; tailscaleCert?: boolean }) => void;
  onCheck: () => void;
  format: (ms: number) => string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  // The text being typed; null shows the saved port, so a refetch or a
  // rejected entry needs no syncing.
  const [portDraft, setPortDraft] = useState<string | null>(null);
  const enabled = data?.enabled ?? false;

  const commitPort = () => {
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
    onSave({ port });
  };

  return (
    <section className="flex flex-col gap-2 py-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 self-start text-sm font-semibold text-bright-fg"
      >
        <ChevronRight
          className={cn("size-4 transition-transform", open && "rotate-90")}
          aria-hidden
        />
        {t("settings.remoteAdvanced")}
      </button>
      {open && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-2 rounded-card border border-border bg-surface px-4 py-3">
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
                onCheckedChange={(next) => onSave({ tailscaleCert: next })}
                disabled={!data || busy}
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
                    format={format}
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0"
                    disabled={!enabled || checking}
                    onClick={onCheck}
                  >
                    {t("settings.remoteTailscaleCheck")}
                  </Button>
                </div>
                <span className="text-xs text-muted">
                  {t("settings.remoteTailscaleRepair")}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 rounded-card border border-border bg-surface px-4 py-3">
            <div className="flex flex-col">
              <label
                htmlFor="remote-access-port"
                className="text-sm font-semibold text-bright-fg"
              >
                {t("settings.remotePort")}
              </label>
              <span className="text-xs text-muted">
                {t("settings.remotePortDesc", {
                  min: PORT_MIN,
                  max: PORT_MAX,
                })}
              </span>
            </div>
            <Input
              id="remote-access-port"
              type="number"
              min={PORT_MIN}
              max={PORT_MAX}
              className="w-24 font-mono"
              value={portDraft ?? String(data?.port ?? "")}
              disabled={!enabled || !data}
              onChange={(e) => setPortDraft(e.target.value)}
              onBlur={commitPort}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
            />
          </div>

          {enabled && data && (
            <div className="flex flex-col gap-2 rounded-card border border-border bg-surface px-4 py-3">
              <span className="text-sm font-semibold text-bright-fg">
                {t("settings.remoteListening")}
              </span>
              {data.listening.length === 0 ? (
                <span className="text-xs text-muted">
                  {t("settings.remoteNoAddress")}
                </span>
              ) : (
                <table className="text-left text-xs">
                  <thead className="text-muted">
                    <tr>
                      <th scope="col" className="pr-4 pb-1 font-normal">
                        {t("settings.remoteColNetwork")}
                      </th>
                      <th scope="col" className="pr-4 pb-1 font-normal">
                        {t("settings.remoteColInterface")}
                      </th>
                      <th scope="col" className="pb-1 font-normal">
                        {t("settings.remoteColAddress")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.listening.map((l) => (
                      <tr key={l.address}>
                        <td className="pr-4 text-fg">
                          {/* An interface that went away tells nothing. */}
                          {l.iface === null
                            ? ""
                            : t(
                                l.tailscale
                                  ? "settings.remoteNetTailscale"
                                  : "settings.remoteNetHome",
                              )}
                        </td>
                        <td className="pr-4 font-mono text-fg">
                          {l.iface ?? ""}
                        </td>
                        <td className="select-text font-mono text-fg">
                          {l.address}
                          {l.error && (
                            <span className="ml-2 text-error">{l.error}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {data.skipped > 0 && (
                <span className="text-xs text-muted">
                  {t("settings.remoteSkipped", { count: data.skipped })}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </section>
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

// "Connect a phone": one place for both QR codes. The user picks what the
// phone should do (pair, or open the app it already paired) and the address it
// connects through; a phone keeps working only through the address it paired
// with, so the same choice serves both.
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/I18nProvider";
import { api } from "@/ipc/client";
import { cn } from "@/lib/utils";
import type { RemotePairing } from "@shared/ipc/schema";

type Mode = "pair" | "open";

export function countdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const s = String(total % 60).padStart(2, "0");
  return `${Math.floor(total / 60)}:${s}`;
}

export function RemoteConnect({
  listenerKey,
  onPairingError,
}: {
  /** Changes with the switch, the port and the bound addresses: the codes
   *  are asked for again, and a pairing code made before is dropped. */
  listenerKey: string;
  onPairingError: () => void;
}) {
  const { t } = useI18n();
  const [mode, setMode] = useState<Mode>("pair");
  const open = useQuery({
    queryKey: ["remote_open_codes", listenerKey],
    queryFn: () => api.remoteOpenCodes(),
    retry: false,
  });
  // The Tailscale certificate first: it is the only connection the phone can
  // verify. Then Tailscale: it works away from home, the home network does not.
  const routes = useMemo(
    () =>
      [...(open.data?.codes ?? [])].sort(
        (a, b) =>
          Number(b.trusted) - Number(a.trusted) ||
          Number(b.tailscale) - Number(a.tailscale),
      ),
    [open.data],
  );
  // By address, so a reorder after the bound addresses change keeps the pick.
  const [picked, setPicked] = useState<string | null>(null);
  const route = routes.find((r) => r.address === picked) ?? routes[0];

  // The pairing secret is tied to the listener it was made for.
  const [pairing, setPairing] = useState<RemotePairing | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [seenKey, setSeenKey] = useState(listenerKey);
  if (seenKey !== listenerKey) {
    setSeenKey(listenerKey);
    setPairing(null);
  }
  // Expired counts as gone, which also ends the interval below.
  const live = pairing && pairing.expiresAt > now ? pairing : null;
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);

  const startPairing = () => {
    api
      .remotePairingStart()
      .then((next) => {
        setNow(Date.now());
        setPairing(next);
      })
      .catch(onPairingError);
  };

  if (!route) {
    if (!open.isError) return null;
    // Without the addresses there is nothing to pick or scan; say so rather
    // than hide the section, and let the user ask again.
    return (
      <section className="flex items-center justify-between gap-3 border-b border-border py-3">
        <div className="flex flex-col">
          <span className="text-sm font-semibold text-bright-fg">
            {t("settings.remoteConnect")}
          </span>
          <span className="text-xs text-error">
            {t("settings.remoteRouteFailed")}
          </span>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          onClick={() => void open.refetch()}
        >
          {t("common.retry")}
        </Button>
      </section>
    );
  }
  const pairCode = live?.codes.find((c) => c.address === route.address);
  const code = mode === "open" ? route : pairCode;

  const note = route.trusted
    ? t("settings.remoteRouteTrusted")
    : route.tailscale
      ? t("settings.remoteRouteTailscale")
      : t("settings.remoteRouteHome");

  return (
    <section className="flex flex-col gap-3 border-b border-border py-3">
      <div className="flex flex-col">
        <span className="text-sm font-semibold text-bright-fg">
          {t("settings.remoteConnect")}
        </span>
        <span className="text-xs text-muted">
          {t("settings.remoteConnectDesc")}
        </span>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-3">
          <div
            role="group"
            aria-label={t("settings.remoteConnect")}
            className="grid grid-cols-2 gap-1 rounded-card border border-border bg-bg p-1"
          >
            {(["pair", "open"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                className={cn(
                  "rounded-control px-2 py-1.5 text-xs transition-colors",
                  mode === m
                    ? "bg-primary text-primary-foreground"
                    : "bg-bg text-muted hover:text-fg",
                )}
              >
                {t(
                  m === "pair"
                    ? "settings.remoteModePair"
                    : "settings.remoteModeOpen",
                )}
              </button>
            ))}
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-xs text-muted">
              {t("settings.remoteRoute")}
            </legend>
            {routes.map((r) => (
              <label
                key={r.address}
                className={cn(
                  "flex cursor-pointer items-start gap-2 rounded-card border bg-surface px-3 py-2",
                  r === route ? "border-primary" : "border-border",
                )}
              >
                <input
                  type="radio"
                  name="remote-route"
                  className="mt-1 accent-primary"
                  checked={r === route}
                  onChange={() => setPicked(r.address)}
                />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex items-center gap-2 text-sm text-fg">
                    {t(
                      r.tailscale
                        ? "settings.remoteNetTailscale"
                        : "settings.remoteNetHome",
                    )}
                    {r === routes[0] && r.tailscale && (
                      <span className="rounded-control bg-primary px-1.5 text-[11px] text-primary-foreground">
                        {t("settings.remoteRecommended")}
                      </span>
                    )}
                  </span>
                  <span className="select-text break-all font-mono text-xs text-fg">
                    {r.iface ? `${r.address} · ${r.iface}` : r.address}
                  </span>
                  {r === route && (
                    <span className="text-xs text-muted">{note}</span>
                  )}
                </span>
              </label>
            ))}
          </fieldset>
          {mode === "pair" && !routes.some((r) => r.trusted) && (
            <span className="text-xs text-muted">
              {t("settings.remotePairSafer")}
            </span>
          )}
        </div>

        <div className="flex flex-col items-center gap-3 rounded-card border border-border bg-surface p-4">
          {code ? (
            // White behind the code: a QR needs a light quiet zone in dark themes.
            <img
              src={code.qr}
              alt={t("settings.remoteQrAlt", { address: code.address })}
              className="size-48 rounded-control bg-white p-2"
            />
          ) : (
            <div className="flex size-48 items-center justify-center rounded-control border border-dashed border-border">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={startPairing}
              >
                <QrCode className="size-4" />
                {t("settings.remoteShowQr")}
              </Button>
            </div>
          )}
          <div className="flex flex-col gap-1 self-stretch text-xs">
            <span className="text-sm text-fg">
              {t(
                mode === "pair"
                  ? "settings.remotePairTitle"
                  : "settings.remoteOpenTitle",
              )}
            </span>
            <span className="text-muted">
              {t(
                mode === "pair"
                  ? "settings.remotePairBody"
                  : "settings.remoteOpenBody",
              )}
            </span>
            {mode === "pair" && live && (
              <span className="text-muted">
                {t("settings.remoteExpires", {
                  time: countdown(live.expiresAt - now),
                })}
              </span>
            )}
            {code && (
              <span className="select-text break-all font-mono text-fg">
                {code.url.replace(/#.*$/, "")}
              </span>
            )}
            {/* A trusted certificate raises no warning, so there is no
                fingerprint to compare. */}
            {mode === "pair" && live && pairCode && !pairCode.trusted && (
              <>
                <span className="text-muted">
                  {t("settings.remotePairWarning")}
                </span>
                <span className="flex flex-col text-muted">
                  {t("settings.remoteFingerprint")}
                  <span className="select-text break-all font-mono text-fg">
                    {live.fingerprint}
                  </span>
                </span>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

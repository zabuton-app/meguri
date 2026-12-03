// "Pair another Meguri": a code another PC's Meguri pastes to open this PC's
// shared workspaces. It is single-use and short-lived, and is tied to the
// listener it was made for, like the phone's pairing QR code.
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/I18nProvider";
import { api } from "@/ipc/client";
import { countdown } from "./RemoteConnect";
import type { RemotePeerCode } from "@shared/ipc/schema";

export function PairAnotherMeguri({
  listenerKey,
  onError,
}: {
  /** Changes with the switch, the port and the bound addresses: a code made
   *  before is dropped. */
  listenerKey: string;
  onError: () => void;
}) {
  const { t } = useI18n();
  const [peer, setPeer] = useState<RemotePeerCode | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [seenKey, setSeenKey] = useState(listenerKey);
  if (seenKey !== listenerKey) {
    setSeenKey(listenerKey);
    setPeer(null);
  }
  const live = peer && peer.expiresAt > now ? peer : null;
  // Stops by itself once the code has expired.
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);

  const start = () => {
    api
      .remotePeerCodeStart()
      .then((next) => {
        setNow(Date.now());
        setPeer(next);
      })
      .catch(onError);
  };

  return (
    <section className="flex flex-col gap-3 border-b border-border py-3">
      <div className="flex flex-col">
        <span className="text-sm font-semibold text-bright-fg">
          {t("settings.hostCode")}
        </span>
        <span className="text-xs text-muted">{t("settings.hostCodeDesc")}</span>
      </div>
      {!peer ? (
        <div>
          <Button variant="outline" size="sm" onClick={start}>
            {t("settings.hostCodeStart")}
          </Button>
        </div>
      ) : (
        <>
          {live ? (
            <div className="flex flex-col gap-2">
              {/* Wrapped in full: the secret sits mid-code, so a one-line
                  field showed the same start for every new code. */}
              <textarea
                readOnly
                rows={4}
                aria-label={t("settings.hostCodeLabel")}
                value={live.code}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full resize-none select-text break-all rounded-control border border-border bg-bg px-2.5 py-1.5 font-mono text-xs text-fg"
              />
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(live.code)
                      .then(() => toast.success(t("settings.hostCodeCopied")))
                      .catch(onError)
                  }
                >
                  {t("settings.hostCodeCopy")}
                </Button>
                <Button variant="outline" size="sm" onClick={start}>
                  {t("settings.hostCodeNew")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <span className="text-sm text-error">
                {t("settings.hostCodeExpired")}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="shrink-0"
                onClick={start}
              >
                {t("settings.hostCodeNew")}
              </Button>
            </div>
          )}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            {live && (
              <span>
                {t("settings.remoteExpires", {
                  time: countdown(live.expiresAt - now),
                })}{" "}
                {t("settings.hostCodeOnce")}
              </span>
            )}
            <span>{t("settings.hostCodeName", { name: peer.name })}</span>
          </div>
        </>
      )}
    </section>
  );
}

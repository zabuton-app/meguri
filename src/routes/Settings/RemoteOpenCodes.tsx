// The phone app's address as a QR code, for a phone that is already paired.
// It carries no secret, so it is shown whenever remote access is listening.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useI18n } from "@/i18n/I18nProvider";
import { api } from "@/ipc/client";

export function RemoteOpenCodes({ listenerKey }: { listenerKey: string }) {
  const { t } = useI18n();
  const query = useQuery({
    // A change of port or of the bound addresses asks again.
    queryKey: ["remote_open_codes", listenerKey],
    queryFn: () => api.remoteOpenCodes(),
    retry: false,
  });
  // Tailscale first: it works away from home, the LAN address does not.
  const codes = useMemo(
    () =>
      [...(query.data?.codes ?? [])].sort(
        (a, b) => Number(b.tailscale) - Number(a.tailscale),
      ),
    [query.data],
  );
  // By address, so a reorder after the bound addresses change keeps the pick.
  const [picked, setPicked] = useState<string | null>(null);
  const code = codes.find((c) => c.address === picked) ?? codes[0];
  if (!code) return null;

  return (
    <section className="flex flex-col gap-3 border-b border-border py-3">
      <div className="flex flex-col">
        <span className="text-sm font-semibold text-bright-fg">
          {t("settings.remoteOpen")}
        </span>
        <span className="text-xs text-muted">
          {t("settings.remoteOpenDesc")}
        </span>
      </div>
      <div className="flex flex-col items-start gap-2">
        {codes.length > 1 && (
          <Select value={code.address} onValueChange={setPicked}>
            <SelectTrigger
              className="w-full"
              aria-label={t("settings.remoteAddress")}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {codes.map((c) => (
                <SelectItem key={c.address} value={c.address}>
                  {c.tailscale ? `${c.address} (Tailscale)` : c.address}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {/* White behind the code: a QR needs a light quiet zone in dark themes. */}
        <img
          src={code.qr}
          alt={t("settings.remoteOpenQrAlt", { address: code.address })}
          className="size-48 rounded-control bg-white p-2"
        />
        <span className="select-text break-all font-mono text-xs text-fg">
          {code.url}
        </span>
      </div>
    </section>
  );
}

// "Add a PC": paste a host's pairing code, see at once whose it is and how
// long it lasts, name this PC, and pair. A code from a host already paired
// pairs again in place instead of adding a second entry.
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { usePeers } from "@/hooks/usePeers";
import { useI18n } from "@/i18n/I18nProvider";
import { api } from "@/ipc/client";
import type { TranslationKey } from "@/i18n/locales/ja";
import type { PeerAddResult } from "@shared/ipc/schema";

const MAX_NAME = 64;

const INSPECT_REASONS: Record<
  "format" | "version" | "expired",
  TranslationKey
> = {
  format: "settings.addPcFormat",
  version: "settings.addPcVersion",
  expired: "settings.addPcExpired",
};

type Failure = Extract<PeerAddResult, { ok: false }>;

/** Ticks once in a while so the time left stays current. */
function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    // The dialog stays mounted while closed: start from the current time.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

export function AddPcDialog({
  open,
  onOpenChange,
  replaceId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The stored PC this pairing replaces ("Pair again"). */
  replaceId?: string;
}) {
  const { t } = useI18n();
  const peers = usePeers();
  const [raw, setRaw] = useState("");
  const [thisName, setThisName] = useState("");
  const [failure, setFailure] = useState<Failure | null>(null);

  const thisNameDefault = peers.data?.thisName ?? "";
  // Seeding the form when the dialog opens, as TagRenameDialog does.
  useEffect(() => {
    if (!open) return;
    /* eslint-disable react-hooks/set-state-in-effect */
    setRaw("");
    setFailure(null);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [open]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (open) setThisName(thisNameDefault.slice(0, MAX_NAME));
  }, [open, thisNameDefault]);

  // A code pasted from a chat or a terminal can carry spaces and line breaks
  // anywhere; the code itself has none.
  const code = raw.replace(/\s+/g, "");
  const inspection = useQuery({
    queryKey: ["peer_code_inspect", code],
    queryFn: () => api.peerCodeInspect(code),
    enabled: open && code !== "",
  });
  const inspected = code === "" ? undefined : inspection.data;
  const now = useNow(open && !!inspected?.ok);

  const add = useMutation({
    mutationFn: api.peerAdd,
    onSuccess: (result) => {
      if (result.ok) onOpenChange(false);
      else setFailure(result);
    },
    onError: () => toast.error(t("settings.peersError")),
  });

  const valid = inspected?.ok ? inspected : null;
  const expired = !!valid && valid.expiresAt <= now;
  const known = !replaceId && valid?.knownPeerId ? valid.knownPeerId : null;
  const name = thisName.trim();
  const canPair = !!valid && !expired && name.length > 0 && !add.isPending;

  const pair = () => {
    if (!canPair) return;
    setFailure(null);
    const target = replaceId ?? known;
    add.mutate({
      code,
      thisName: name,
      ...(target ? { replaceId: target } : {}),
    });
  };

  const host = valid?.name ?? "";
  let hint: { text: string; ok: boolean } | null = null;
  if (inspected && !inspected.ok)
    hint = { text: t(INSPECT_REASONS[inspected.reason]), ok: false };
  else if (expired) hint = { text: t("settings.addPcExpired"), ok: false };
  else if (valid)
    hint = {
      text: t("settings.addPcCodeOk", {
        name: valid.name,
        count: valid.addressCount,
        minutes: Math.max(1, Math.ceil((valid.expiresAt - now) / 60_000)),
      }),
      ok: true,
    };

  const failureText = (f: Failure): string => {
    switch (f.reason) {
      case "unreachable":
        return t("settings.addPcUnreachable", {
          addresses: (f.tried ?? []).join(", "),
          name: host,
        });
      case "rejected":
        return t("settings.addPcRejected", { name: host });
      case "host_old":
        return t("settings.addPcHostOld", { name: host });
      case "client_old":
        return t("settings.addPcClientOld");
      default:
        return t(INSPECT_REASONS[f.reason]);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            pair();
          }}
        >
          <DialogHeader className="p-5 pb-3">
            <DialogTitle className="text-base">
              {t("settings.peersAdd")}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted">
              {t("settings.addPcDesc")}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 px-5 pb-5">
            <div className="flex flex-col gap-1">
              <label
                htmlFor="add-pc-code"
                className="text-xs font-semibold text-bright-fg"
              >
                {t("settings.addPcCode")}
              </label>
              <Input
                id="add-pc-code"
                autoFocus
                spellCheck={false}
                autoComplete="off"
                className="font-mono text-xs"
                value={raw}
                maxLength={4096}
                onChange={(e) => {
                  setRaw(e.target.value);
                  setFailure(null);
                }}
              />
              {hint && (
                <span
                  className={`text-2xs ${hint.ok ? "text-success" : "text-error"}`}
                >
                  {hint.text}
                </span>
              )}
              {known && !expired && (
                <span className="text-2xs text-muted">
                  {t("settings.addPcKnown")}
                </span>
              )}
            </div>
            <div className="flex flex-col gap-1">
              <label
                htmlFor="add-pc-name"
                className="text-xs font-semibold text-bright-fg"
              >
                {t("settings.addPcThisName")}
              </label>
              <Input
                id="add-pc-name"
                value={thisName}
                maxLength={MAX_NAME}
                onChange={(e) => setThisName(e.target.value)}
              />
              <span className="text-2xs text-muted">
                {t("settings.addPcThisNameDesc")}
              </span>
            </div>
            {failure && (
              <div
                role="alert"
                className="rounded-control border border-error bg-error/10 px-3 py-2 text-xs text-fg"
              >
                {failure.reason === "unreachable" && (
                  <p className="font-semibold text-error">
                    {t("settings.addPcUnreachableTitle", { name: host })}
                  </p>
                )}
                <p>{failureText(failure)}</p>
              </div>
            )}
          </div>
          <DialogFooter className="border-t border-border p-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={!canPair}>
              {failure?.reason === "unreachable"
                ? t("settings.addPcRetry")
                : t("settings.addPcPair")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

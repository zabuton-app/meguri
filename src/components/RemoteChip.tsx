// The header's stand-in for the folder path while a paired PC's workspace is
// open: whose PC (initials and status, as in the rail), which workspace, and
// that it can only be viewed from here.
import { ChevronRight } from "lucide-react";
import type { AppStatus } from "@shared/ipc/schema";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/i18n/I18nProvider";
import { PEER_TONE_DOT, peerInitials, peerStatusTone } from "@/lib/remote";

export function RemoteChip({
  remote,
}: {
  remote: NonNullable<AppStatus["remote"]>;
}) {
  const { t } = useI18n();
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs">
      <span className="flex min-w-0 items-center gap-1.5 rounded-full border border-border py-0.5 pl-1 pr-2.5">
        <span
          aria-hidden
          className="flex h-4.5 shrink-0 items-center gap-1 rounded-full bg-overlay px-1.5 text-2xs font-bold text-fg"
        >
          {peerInitials(remote.host)}
          <span
            className={`size-1.5 rounded-full ${PEER_TONE_DOT[peerStatusTone(remote.status)]}`}
          />
        </span>
        <span className="truncate text-muted" title={remote.host}>
          {remote.host}
        </span>
        <ChevronRight aria-hidden className="size-3 shrink-0 text-muted" />
        <span className="truncate font-medium text-fg" title={remote.workspace}>
          {remote.workspace}
        </span>
      </span>
      <Badge
        variant="outline"
        className="rounded-full font-normal text-muted"
        title={t("remote.readOnlyHint")}
      >
        {t("remote.readOnly")}
      </Badge>
    </span>
  );
}

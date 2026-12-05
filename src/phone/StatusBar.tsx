// The phone's status bar: the desktop's counts (the scope's total and the
// files shown), without its scan and job status, which the phone cannot act on.
import { useQuery } from "@tanstack/react-query";
import { Database, Eye } from "lucide-react";
import { api } from "@/ipc/client";
import { useI18n } from "@/i18n/I18nProvider";

interface Props {
  /** Keys the total, so a switch never shows the previous workspace's. */
  workspaceId: string;
  /** Files shown; null while nothing narrows the library, so the total is. */
  shown: number | null;
  /** More files match than are loaded, so `shown` is a lower bound. */
  more: boolean;
  className?: string;
}

export function StatusBar({ workspaceId, shown, more, className }: Props) {
  const { t, lang } = useI18n();
  // The bridge sends the selected workspace, which is the page's.
  const stats = useQuery({
    queryKey: ["workspace_stats", workspaceId],
    queryFn: api.workspaceStats,
  });
  const total = stats.data?.fileCount;
  const count = shown ?? total;
  const totalLabel =
    total != null ? t("statusbar.total", { count: total }) : null;
  // "1,000+" is many, whatever the number: a string takes the `other` form.
  const shownLabel =
    count != null
      ? t("statusbar.shown", {
          count: more ? `${count.toLocaleString(lang)}+` : count,
        })
      : null;
  if (!totalLabel && !shownLabel) return null;

  return (
    <footer
      data-slot="status-bar"
      aria-label={t("statusbar.label")}
      className={`flex shrink-0 items-center gap-4 overflow-hidden px-3 text-xs text-muted ${className ?? ""}`.trim()}
    >
      {totalLabel && (
        <span className="flex min-w-0 items-center gap-1.5">
          <Database size={12} className="shrink-0 opacity-70" aria-hidden />
          <span className="truncate">{totalLabel}</span>
        </span>
      )}
      {shownLabel && (
        <span className="flex min-w-0 items-center gap-1.5">
          <Eye size={12} className="shrink-0 opacity-70" aria-hidden />
          <span className="truncate">{shownLabel}</span>
        </span>
      )}
    </footer>
  );
}

// Scan progress bar. Subscribes to scan IPC events and shows the walk/thumbnail phases.
import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { api, events } from "@/ipc/client";
import { spansEveryWorkspace } from "@shared/workspaceIds";
import { useI18n } from "@/i18n/I18nProvider";
import type { ThumbDone } from "@/ipc/client";
import type { TranslationKey } from "@/i18n/locales/ja";

interface ProgressState {
  phase: string;
  done: number;
  total: number;
  active: boolean;
}

const PHASE_KEY: Record<string, TranslationKey> = {
  walk: "scan.phaseWalk",
  hash: "scan.phaseHash",
  index: "scan.phaseIndex",
  thumbnail: "scan.phaseThumbnail",
  tags: "scan.phaseTags",
  exif: "scan.phaseExif",
};

export function ScanProgress({
  onThumbDone,
  wsId,
}: {
  onThumbDone?: (event: ThumbDone) => void;
  wsId?: string | null;
}) {
  const { t, lang } = useI18n();
  const [state, setState] = useState<ProgressState>({
    phase: "",
    done: 0,
    total: 0,
    active: false,
  });

  useEffect(() => {
    let hideTimer: ReturnType<typeof setTimeout> | undefined;

    const unlistens = [
      events.onScanProgress((p) =>
        setState({
          phase: p.phase,
          done: p.done,
          total: p.total,
          active: true,
        }),
      ),
      events.onThumbDone((event) => onThumbDone?.(event)),
      events.onScanDone(() => {
        hideTimer = setTimeout(
          () => setState((s) => ({ ...s, active: false })),
          1200,
        );
      }),
    ];

    return () => {
      unlistens.forEach((u) => u());
      if (hideTimer) clearTimeout(hideTimer);
    };
  }, [onThumbDone]);

  if (!state.active) return null;

  // total === 0 means the total is not yet known (e.g. during walk): show an
  // indeterminate bar and just the running count instead of a percentage.
  const indeterminate = state.total <= 0;
  const pct = indeterminate ? 0 : Math.round((state.done / state.total) * 100);
  const phaseLabel = PHASE_KEY[state.phase]
    ? t(PHASE_KEY[state.phase])
    : state.phase;

  return (
    <div className="fixed bottom-[max(2.5rem,calc(1rem+var(--meguri-player-bar-inset)))] left-4 z-30 w-72 rounded-control border border-border bg-surface px-3 py-2 shadow-lg shadow-black/25">
      <div className="flex items-center justify-between text-xs text-muted">
        <span className="truncate">
          {phaseLabel}{" "}
          {indeterminate
            ? state.done.toLocaleString(lang)
            : `${state.done.toLocaleString(lang)}/${state.total.toLocaleString(lang)}`}
        </span>
        <div className="flex shrink-0 items-center gap-2">
          <span>{indeterminate ? "…" : `${pct}%`}</span>
          <button
            type="button"
            onClick={() =>
              void api.scanCancel(
                wsId && !spansEveryWorkspace(wsId) ? wsId : undefined,
              )
            }
            title={t("scan.cancel")}
            aria-label={t("scan.cancel")}
            className="rounded-item p-0.5 text-muted hover:bg-fg/10 hover:text-fg"
          >
            <X size={12} />
          </button>
        </div>
      </div>
      <div
        role="progressbar"
        aria-label={phaseLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={indeterminate ? undefined : pct}
        className="mt-1 h-1 w-full overflow-hidden rounded-full bg-overlay"
      >
        {indeterminate ? (
          <div className="h-full w-1/3 animate-pulse rounded-full bg-primary" />
        ) : (
          <div
            className="h-full bg-primary transition-all"
            style={{ width: `${pct}%` }}
          />
        )}
      </div>
    </div>
  );
}

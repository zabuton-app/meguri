// Shown while culling mode is on: the keys it takes and what the session has
// marked so far (see useCulling).
import type { TFunc } from "@/i18n/I18nProvider";
import type { CullingTally } from "./useCulling";

export function CullingBar({
  tally,
  onStop,
  t,
}: {
  tally: CullingTally;
  onStop: () => void;
  t: TFunc;
}) {
  const keys: [string, string][] = [
    ["P", t("culling.keep")],
    ["X", t("culling.reject")],
    ["1–5", t("culling.rate")],
    ["0", t("culling.clearRating")],
  ];
  return (
    <div
      data-slot="culling-bar"
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-card border border-border bg-primary/15 px-3 py-2 text-xs text-muted"
    >
      <span className="font-semibold text-primary">{t("culling.title")}</span>
      {keys.map(([key, label]) => (
        <span key={key} className="inline-flex items-center gap-1">
          <kbd className="rounded-control border border-border-strong bg-surface px-1 font-mono text-fg">
            {key}
          </kbd>
          {label}
        </span>
      ))}
      <span className="ml-auto">{t("culling.tally", { ...tally })}</span>
      <button
        type="button"
        onClick={onStop}
        className="inline-flex items-center gap-1 font-medium text-fg hover:underline"
      >
        <kbd className="rounded-control border border-border-strong bg-surface px-1 font-mono">
          C
        </kbd>
        {t("culling.stop")}
      </button>
    </div>
  );
}

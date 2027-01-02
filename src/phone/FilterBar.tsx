import { Heart, LayoutGrid, List, Star, X } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import { MEDIA_KINDS, kindLabel } from "@/lib/mediaKind";
import { cn } from "@/lib/utils";
import { THIN_SCROLL } from "./Frame";
import type { LibraryFilters } from "./filters";
import type { ViewMode } from "./viewMode";

const chip = "min-h-11 shrink-0 rounded-full border border-border px-4 text-sm";

export function FilterBar({
  value,
  onChange,
  preset,
}: {
  value: LibraryFilters;
  onChange: (f: LibraryFilters) => void;
  /** Conditions the library was opened with, under one name. */
  preset?: { title: string; onRemove: () => void };
}) {
  const { t } = useI18n();
  return (
    <div
      data-slot="filter-bar"
      className={cn(
        // The padding, taken back by the margin, keeps a shadow a theme gives
        // the buttons from being cut off by the scroller.
        "-mb-1 flex items-center gap-2 overflow-x-auto pb-1 text-fg",
        THIN_SCROLL,
      )}
    >
      {preset && (
        <button
          type="button"
          onClick={preset.onRemove}
          aria-label={t("phone.removeCondition", { name: preset.title })}
          className={cn(
            chip,
            "flex items-center gap-1.5 bg-primary/15 pr-3 font-medium",
          )}
        >
          {preset.title}
          <X className="h-4 w-4" aria-hidden />
        </button>
      )}
      <div
        role="group"
        aria-label={t("filter.kindFilter")}
        className="flex shrink-0 gap-2"
      >
        <button
          type="button"
          aria-pressed={value.kind === null}
          onClick={() => onChange({ ...value, kind: null })}
          className={cn(
            chip,
            value.kind === null && "bg-primary/15 font-medium",
          )}
        >
          {t("filter.all")}
        </button>
        {MEDIA_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={value.kind === k}
            onClick={() => onChange({ ...value, kind: k })}
            className={cn(
              chip,
              value.kind === k && "bg-primary/15 font-medium",
            )}
          >
            {kindLabel(t, k)}
          </button>
        ))}
      </div>
      <div className="h-6 w-px shrink-0 bg-border" aria-hidden />
      <button
        type="button"
        aria-label={t("phone.favorites")}
        aria-pressed={value.favorite}
        onClick={() => onChange({ ...value, favorite: !value.favorite })}
        className={cn(
          "flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-error",
          value.favorite && "bg-error/20 ring-1 ring-error",
        )}
      >
        <Heart
          className="h-5 w-5"
          fill={value.favorite ? "currentColor" : "none"}
          aria-hidden
        />
      </button>
      <div
        role="group"
        aria-label={t("phone.ratingFilter")}
        className="flex h-10 shrink-0 items-center"
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            aria-label={t("phone.ratingAtLeast", { count: n })}
            aria-pressed={value.ratingMin === n}
            onClick={() =>
              onChange({ ...value, ratingMin: value.ratingMin === n ? 0 : n })
            }
            className="flex h-10 w-[34px] items-center justify-center text-warn"
          >
            <Star
              className="h-5 w-5"
              fill={n <= value.ratingMin ? "currentColor" : "none"}
              aria-hidden
            />
          </button>
        ))}
      </div>
    </div>
  );
}

export function ViewToggle({
  value,
  onChange,
}: {
  value: ViewMode;
  onChange: (m: ViewMode) => void;
}) {
  const { t } = useI18n();
  const items = [
    { mode: "list", Icon: List, label: t("phone.viewList") },
    { mode: "grid", Icon: LayoutGrid, label: t("phone.viewGrid") },
  ] as const;
  return (
    <div
      role="group"
      aria-label={t("phone.view")}
      className="flex shrink-0 rounded-xl bg-surface p-[3px]"
    >
      {items.map(({ mode, Icon, label }) => (
        <button
          key={mode}
          type="button"
          aria-label={label}
          aria-pressed={value === mode}
          onClick={() => onChange(mode)}
          className={cn(
            "flex h-[38px] w-10 items-center justify-center rounded-[9px]",
            value === mode ? "bg-bg text-primary" : "text-muted",
          )}
        >
          <Icon className="h-5 w-5" aria-hidden />
        </button>
      ))}
    </div>
  );
}

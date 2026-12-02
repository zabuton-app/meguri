import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/utils";
import { SCALES, useScale } from "./scale";

/** The "Aa" button and its panel: smaller, the size, larger, reset. */
export function ScaleMenu() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [scale, setScale] = useScale();
  const i = SCALES.indexOf(scale);
  const step =
    "flex h-11 w-11 items-center justify-center rounded-[10px] bg-surface disabled:opacity-40";
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        aria-label={t("phone.textSize")}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex h-[44px] w-11 items-center justify-center rounded-xl bg-surface text-[15px] font-semibold",
          open ? "text-primary" : "text-muted",
        )}
      >
        Aa
      </button>
      {open && (
        <div className="absolute right-0 top-full z-20 mt-2 flex w-56 flex-col gap-2 rounded-xl border border-border bg-bg p-3 shadow-lg">
          <span className="text-xs text-muted">{t("phone.textSize")}</span>
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label={t("phone.textSmaller")}
              disabled={i <= 0}
              onClick={() => setScale(SCALES[i - 1])}
              className={step}
            >
              <Minus className="h-5 w-5" aria-hidden />
            </button>
            <span className="text-base font-semibold tabular-nums">
              {Math.round(scale * 100)}%
            </span>
            <button
              type="button"
              aria-label={t("phone.textLarger")}
              disabled={i >= SCALES.length - 1}
              onClick={() => setScale(SCALES[i + 1])}
              className={step}
            >
              <Plus className="h-5 w-5" aria-hidden />
            </button>
          </div>
          <button
            type="button"
            disabled={scale === 1}
            onClick={() => setScale(1)}
            className="min-h-11 rounded-[10px] text-sm text-primary disabled:opacity-40"
          >
            {t("phone.textReset")}
          </button>
        </div>
      )}
    </div>
  );
}

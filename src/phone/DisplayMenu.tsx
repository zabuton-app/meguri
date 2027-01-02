import { useEffect, useRef, useState } from "react";
import { Minus, Monitor, Moon, Plus, Sun } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/utils";
import { SCALES, useScale } from "./scale";
import { setAppearance, useAppearance } from "./theme";

const APPEARANCES = [
  ["light", Sun, "settings.light"],
  ["dark", Moon, "settings.dark"],
  ["system", Monitor, "settings.system"],
] as const;

/** The "Aa" button and its panel: the text size, and light or dark. */
export function DisplayMenu() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [scale, setScale] = useScale();
  const appearance = useAppearance();
  const ref = useRef<HTMLDivElement>(null);
  // A tap anywhere else closes it (and still does what it was for, such as
  // opening a file), as does Escape: the panel must never outlive the screen
  // it was opened on.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const i = SCALES.indexOf(scale);
  const step =
    "flex h-11 w-11 items-center justify-center rounded-[10px] bg-surface disabled:opacity-40";
  return (
    // Not relative: the panel hangs from the right edge of the header's group,
    // as the sort panel does, so it stays on a narrow screen.
    <div ref={ref} className="shrink-0">
      <button
        type="button"
        aria-label={t("phone.display")}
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
        <div
          // A theme may make --c-bg see-through in the title bar, and this
          // panel hangs over the files: the page's own color goes under it.
          style={{
            background:
              "linear-gradient(var(--c-bg), var(--c-bg)), var(--phone-page-bg, var(--c-bg))",
          }}
          // Lengths taken from the viewport need dividing by the text scale: at
          // the largest, the panel is as wide as a phone, and too tall for one
          // in landscape.
          className="absolute right-0 top-full z-20 mt-2 flex max-h-[calc(100dvh/var(--phone-scale,1)-90px)] w-56 max-w-[calc(100vw/var(--phone-scale,1)-40px)] flex-col gap-2 overflow-y-auto rounded-xl border border-border p-3 text-fg shadow-lg"
        >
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
          <span className="border-t border-border pt-3 text-xs text-muted">
            {t("settings.appearance")}
          </span>
          <div
            role="group"
            aria-label={t("settings.appearance")}
            className="grid grid-cols-3 gap-1"
          >
            {APPEARANCES.map(([value, Icon, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={appearance === value}
                onClick={() => setAppearance(value)}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-1 rounded-[10px] bg-surface text-xs",
                  // Not filled with the primary color: the text on it would be
                  // --c-bg, which a theme may make see-through here.
                  appearance === value
                    ? "text-primary ring-2 ring-primary ring-inset"
                    : "text-muted",
                )}
              >
                <Icon className="h-5 w-5" aria-hidden />
                {t(label)}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

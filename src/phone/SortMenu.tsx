import { useEffect, useRef, useState } from "react";
import { ArrowDownWideNarrow, ArrowUpNarrowWide, Check } from "lucide-react";
import { MANUAL_SORT } from "@shared/sortDir";
import { useI18n } from "@/i18n/I18nProvider";
import { SORT_KEYS } from "@/lib/sortLabel";
import { cn } from "@/lib/utils";
import { PHONE_SORTS, isCollection, pickSort, type Sort } from "./sort";

/**
 * The sort button and its panel: the sorts the phone offers, and the direction
 * to read them in. A collection also offers its own manual order. It has the
 * shape of DisplayMenu, so the header keeps its one row of buttons.
 */
export function SortMenu({
  workspaceId,
  value,
  onChange,
}: {
  workspaceId: string;
  value: Sort;
  onChange: (choice: Sort) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // A tap anywhere else closes it (and still does what it was for), as does
  // Escape: the panel must never outlive the screen it was opened on.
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

  const keys = isCollection(workspaceId)
    ? [...PHONE_SORTS, MANUAL_SORT]
    : PHONE_SORTS;
  const manual = value.sort === MANUAL_SORT;
  const dir = value.dir === "desc" ? "desc" : "asc";
  const DirIcon = dir === "asc" ? ArrowUpNarrowWide : ArrowDownWideNarrow;
  const item =
    "flex min-h-11 items-center gap-2 rounded-[10px] px-2 text-left text-sm";

  return (
    // The panel hangs from the whole button group, which is relative, so its
    // right edge lines up with the last control on a narrow screen.
    <div ref={ref} className="shrink-0">
      <button
        type="button"
        aria-label={t("phone.sort")}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex h-[44px] w-11 items-center justify-center rounded-xl bg-surface",
          open ? "text-primary" : "text-muted",
        )}
      >
        <DirIcon className="h-5 w-5" aria-hidden />
      </button>
      {open && (
        <div
          // A theme may make --c-bg see-through in the title bar, and this
          // panel hangs over the files: the page's own color goes under it.
          style={{
            background:
              "linear-gradient(var(--c-bg), var(--c-bg)), var(--phone-page-bg, var(--c-bg))",
          }}
          // A height taken from the viewport needs dividing by the phone's
          // text scale, and the panel must still scroll in landscape.
          className="absolute top-full right-0 z-20 mt-2 flex max-h-[calc(100dvh/var(--phone-scale,1)-90px)] w-56 flex-col gap-1 overflow-y-auto rounded-xl border border-border p-3 text-fg shadow-lg"
        >
          <span className="text-xs text-muted">{t("phone.sort")}</span>
          {keys.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={value.sort === key}
              onClick={() => onChange(pickSort(key))}
              className={cn(
                item,
                value.sort === key && "bg-primary/15 font-medium",
              )}
            >
              <Check
                className={cn(
                  "h-4 w-4 shrink-0",
                  value.sort === key ? "opacity-100" : "opacity-0",
                )}
                aria-hidden
              />
              {t(SORT_KEYS[key] ?? "sort.added")}
            </button>
          ))}
          {/* Manual order is the collection's own arrangement; there is no
              direction to reverse, as on the desktop. */}
          {!manual && (
            <button
              type="button"
              // The label names the direction it switches to, as the desktop
              // does, so a screen reader reads the same as the visible text.
              aria-label={t(dir === "asc" ? "sort.asc" : "sort.desc")}
              onClick={() =>
                onChange({
                  sort: value.sort,
                  dir: dir === "asc" ? "desc" : "asc",
                })
              }
              className={cn(
                item,
                "mt-1 border-t border-border pt-2 text-muted",
              )}
            >
              <DirIcon className="h-4 w-4 shrink-0" aria-hidden />
              {t(dir === "asc" ? "sort.asc" : "sort.desc")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

import { useState } from "react";
import { ALL_ID } from "@shared/workspaceIds";
import { useI18n } from "@/i18n/I18nProvider";
import { appGlyph, appName } from "@/lib/appName";
import { cn } from "@/lib/utils";
import { THIN_SCROLL } from "./Frame";
import { useHostLogo } from "./logo";
import { entryIcon, type Entry } from "./WorkspacePicker";

// The desktop's workspace rail, on the chrome beside the library panel.
export function WorkspaceRail({
  workspaces,
  current,
  onSelect,
}: {
  workspaces: Entry[];
  current: string;
  onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  const logo = useHostLogo();
  // The src that failed to load, so a new one gets its own try.
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <nav className="flex w-[76px] shrink-0 flex-col items-center gap-3 py-2">
      {logo && logo !== failed ? (
        <img
          src={logo}
          alt={appName()}
          draggable={false}
          onError={() => setFailed(logo)}
          className="size-[50px] shrink-0"
        />
      ) : (
        <span className="text-[30px] leading-none font-bold" aria-hidden>
          {appGlyph()}
        </span>
      )}
      <div className="h-px w-10 shrink-0 bg-border" aria-hidden />
      <div
        className={cn(
          "flex min-h-0 flex-col items-center gap-2 overflow-y-auto",
          THIN_SCROLL,
        )}
      >
        {workspaces.map((w) => {
          const selected = w.id === current;
          const isAll = w.id === ALL_ID;
          return (
            <button
              key={w.id}
              type="button"
              onClick={() => onSelect(w.id)}
              aria-label={isAll ? t("workspace.all") : w.label}
              title={
                w.count === undefined ? undefined : `${w.label} (${w.count})`
              }
              aria-current={selected ? "true" : undefined}
              className={cn(
                "flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] text-lg",
                selected ? "bg-primary text-primary-foreground" : "bg-surface",
              )}
            >
              {w.emoji ??
                entryIcon(w.id, cn("size-5", selected && "fill-current")) ??
                // By code point, so a surrogate pair is not cut in half.
                Array.from(w.label)[0] ??
                ""}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

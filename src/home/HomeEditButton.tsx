// Beside Home's name in the title bar, as the pencil of any other workspace:
// starts arranging Home, and ends it.
import { Pencil } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/utils";

export interface HomeEditing {
  editing: boolean;
  onEdit: (editing: boolean) => void;
}

export function HomeEditButton({ editing, onEdit }: HomeEditing) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      data-slot="home-edit"
      data-tour="home-edit"
      onClick={() => onEdit(!editing)}
      aria-pressed={editing}
      aria-label={t("home.edit.start")}
      title={t("home.edit.start")}
      className={cn(
        "flex size-5 shrink-0 items-center justify-center rounded transition",
        editing
          ? "bg-primary/20 text-fg"
          : "text-muted hover:bg-fg/10 hover:text-fg",
      )}
    >
      <Pencil className="size-3" />
    </button>
  );
}

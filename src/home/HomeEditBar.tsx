// Above Home's modules: the way into its edit mode, and while in it what
// applies to Home as a whole.
import { Check, Pencil, Plus, RotateCcw } from "lucide-react";
import { useConfirm } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n } from "@/i18n/I18nProvider";
import type { HomeQueryId } from "./modules";
import { useQueryChoices } from "./useQueryChoices";

interface Props {
  editing: boolean;
  /** The window is too narrow to arrange anything. */
  stacked: boolean;
  onEdit: (editing: boolean) => void;
  onAdd: (query: HomeQueryId) => void;
  onReset: () => void;
}

export function HomeEditBar({
  editing,
  stacked,
  onEdit,
  onAdd,
  onReset,
}: Props) {
  const { t } = useI18n();
  const confirm = useConfirm();

  if (!editing)
    return (
      <div className="mb-2 flex justify-end">
        <Button
          data-slot="home-edit"
          variant="ghost"
          size="compact"
          className="text-muted"
          onClick={() => onEdit(true)}
        >
          <Pencil />
          {t("home.edit.start")}
        </Button>
      </div>
    );

  const reset = async () => {
    const confirmed = await confirm({
      message: t("home.edit.resetConfirm"),
      confirmText: t("home.edit.resetAction"),
      destructive: true,
    });
    if (confirmed) onReset();
  };
  return (
    <div
      data-slot="home-edit-bar"
      // Over the modules, and over one being dragged.
      className="sticky top-2 z-20 mb-2 flex flex-wrap items-center gap-2 rounded-card border border-border bg-popover p-2 text-popover-foreground shadow-lg"
    >
      {stacked ? (
        <p className="text-sm text-muted">{t("home.edit.tooNarrow")}</p>
      ) : (
        <>
          <AddModuleMenu onAdd={onAdd} />
          <Button
            variant="ghost"
            size="compact"
            className="text-muted"
            onClick={() => void reset()}
          >
            <RotateCcw />
            {t("home.edit.reset")}
          </Button>
        </>
      )}
      <Button size="compact" className="ml-auto" onClick={() => onEdit(false)}>
        <Check />
        {t("home.edit.done")}
      </Button>
    </div>
  );
}

export function AddModuleMenu({
  onAdd,
}: {
  onAdd: (query: HomeQueryId) => void;
}) {
  const { t } = useI18n();
  const choices = useQueryChoices();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button data-slot="home-add" variant="outline" size="compact">
          <Plus />
          {t("home.edit.add")}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto"
      >
        {choices.map(({ query, title }) => (
          <DropdownMenuItem key={query} onSelect={() => onAdd(query)}>
            {title}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

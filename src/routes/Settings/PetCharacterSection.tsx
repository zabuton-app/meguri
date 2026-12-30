// Settings: who the pet is. The zabuton comes first, then the pets in the
// Codex format found in <userData>/pets and in Codex's own folder. A pet is
// added by putting it in the folder; the list follows when the window gets the
// focus back.
import { useCallback, type ReactNode } from "react";
import { Check, FolderOpen } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/ipc/client";
import type { PetEntry } from "@/ipc/types";
import { ZABUTON, type PetBox } from "@/components/pet/petCharacter";
import { PetSheetSprite } from "@/components/pet/PetSheetSprite";
import { PetSprite } from "@/components/pet/PetSprite";
import { Button } from "@/components/ui/button";
import { usePetCharacter, usePets, usePetSheet } from "@/hooks/usePets";
import { useI18n } from "@/i18n/I18nProvider";
import { usePreferences } from "@/settings/PreferencesProvider";

/** A quarter of a sheet's cell; the zabuton at ×2 is as wide. */
const PREVIEW: PetBox = { width: 48, height: 52, unit: 2 };

const noop = () => {};

interface CardProps {
  active: boolean;
  disabled: boolean;
  onClick: () => void;
}

function CharacterCard({
  active,
  disabled,
  onClick,
  preview,
  name,
  note,
}: CardProps & { preview: ReactNode; name: string; note?: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={
        "flex items-center gap-3 rounded-card border bg-surface px-3 py-2 text-left transition disabled:opacity-60 " +
        (active
          ? "border-primary ring-1 ring-primary"
          : "border-border enabled:hover:border-primary")
      }
    >
      <span
        className="flex shrink-0 items-end overflow-hidden"
        style={{ width: PREVIEW.width, height: PREVIEW.height }}
      >
        {preview}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm text-fg">{name}</span>
        {note && <span className="text-xs text-muted">{note}</span>}
      </span>
      {active && <Check className="size-4 shrink-0 text-primary" />}
    </button>
  );
}

function SheetCard({ pet, disabled, ...card }: CardProps & { pet: PetEntry }) {
  const { t } = useI18n();
  const { url, rows, failed } = usePetSheet(pet);
  return (
    <CharacterCard
      {...card}
      disabled={disabled || failed}
      name={pet.name}
      note={
        failed
          ? t("settings.petUnusable")
          : pet.source === "codex"
            ? t("settings.petFromCodex")
            : undefined
      }
      preview={
        url &&
        rows && (
          <PetSheetSprite
            character={{ id: pet.id, name: pet.name, url, rows }}
            box={PREVIEW}
            state="idle"
            dir={1}
            paused
            still
            onDone={noop}
          />
        )
      }
    />
  );
}

export function PetCharacterSection() {
  const { t } = useI18n();
  const { petVisible, petCharacter, setPetCharacter } = usePreferences();
  const { pets } = usePets();
  // What is really out: the zabuton stands in for a pick that is missing or
  // broken. While a pick is still loading, the pick itself.
  const character = usePetCharacter();
  const current =
    character === null
      ? petCharacter
      : character === ZABUTON
        ? ZABUTON
        : character.id;

  const openFolder = useCallback(() => {
    api
      .petsOpenFolder()
      .catch(() => toast.error(t("settings.petOpenFolderError")));
  }, [t]);

  return (
    <section className="flex flex-col gap-3 border-b border-border py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col">
          <span className="text-sm font-semibold text-bright-fg">
            {t("settings.petCharacter")}
          </span>
          <span className="text-xs text-muted">
            {t("settings.petCharacterHint")}
          </span>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0 gap-1.5"
          onClick={openFolder}
        >
          <FolderOpen className="size-4" />
          {t("settings.petOpenFolder")}
        </Button>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <CharacterCard
          active={current === ZABUTON}
          disabled={!petVisible}
          onClick={() => setPetCharacter(ZABUTON)}
          name={t("settings.petZabuton")}
          preview={
            <PetSprite
              state="idle"
              scale={PREVIEW.unit}
              paused
              still
              onDone={noop}
            />
          }
        />
        {pets?.map((pet) => (
          <SheetCard
            key={pet.id}
            pet={pet}
            active={current === pet.id}
            disabled={!petVisible}
            onClick={() => setPetCharacter(pet.id)}
          />
        ))}
      </div>
    </section>
  );
}

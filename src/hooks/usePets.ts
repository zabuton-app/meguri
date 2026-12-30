// The pets that can take the zabuton's place, and which one does. Main lists
// them; the pick is a preference, kept as it is while the pet is missing or
// broken, so the pet comes back with its files.
import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/ipc/client";
import type { PetEntry } from "@/ipc/types";
import { useAppStatus } from "@/hooks/useAppStatus";
import { usePreferences } from "@/settings/PreferencesProvider";
import { ZABUTON, type PetCharacter } from "@/components/pet/petCharacter";
import {
  loadPetSheet,
  petSheetUrl,
  type SheetRows,
} from "@/components/pet/petSheet";

const PETS_KEY = ["pets"] as const;

/**
 * The pets found in the two folders. They are read again on mount and whenever
 * the window gets the focus back, which is when one has just been added.
 */
export function usePets(enabled = true): {
  pets: PetEntry[] | undefined;
  /** They could not be listed, and never were. */
  failed: boolean;
} {
  const qc = useQueryClient();
  const { data, isError } = useQuery({
    queryKey: PETS_KEY,
    queryFn: () => api.petsList(),
    enabled,
    retry: false,
    refetchOnMount: "always",
  });

  // React Query's own refetch on focus follows visibilitychange, which a
  // window that was merely behind another one does not fire.
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => void qc.invalidateQueries({ queryKey: PETS_KEY });
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [enabled, qc]);

  return { pets: data, failed: isError && !data };
}

/** A pet's sheet, loaded and checked. `rows` is undefined until it is. */
export function usePetSheet(pet: PetEntry | undefined): {
  url: string | null;
  rows: SheetRows | undefined;
  failed: boolean;
} {
  const mediaBase = useAppStatus().data?.mediaBase;
  const url = pet && mediaBase ? petSheetUrl(mediaBase, pet) : null;
  const { data, isError } = useQuery({
    queryKey: ["petSheet", url],
    queryFn: () => loadPetSheet(url!),
    enabled: url != null,
    // The URL carries the sheet's version.
    staleTime: Infinity,
    retry: false,
  });
  return { url, rows: data, failed: isError };
}

/** Who the pet is; null while the pick is still being looked up. */
export function usePetCharacter(): PetCharacter | null {
  const { petCharacter } = usePreferences();
  const picked = petCharacter !== ZABUTON;
  const { pets, failed: unlisted } = usePets(picked);
  const pet = pets?.find((p) => p.id === petCharacter);
  const { url, rows, failed: unusable } = usePetSheet(picked ? pet : undefined);
  if (!picked || unlisted || unusable || (pets && !pet)) return ZABUTON;
  if (!pet || !url || !rows) return null;
  return { id: pet.id, name: pet.name, url, rows };
}

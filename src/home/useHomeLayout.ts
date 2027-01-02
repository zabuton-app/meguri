// Home's modules and where they are, as main keeps them.
import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/ipc/client";
import type { HomeLayout } from "@/ipc/types";
import { DEFAULT_LAYOUT, type HomeModuleSpec } from "./modules";

const HOME_LAYOUT_KEY = ["home_layout"] as const;

export function useHomeLayout(): {
  /** Undefined until read. */
  modules: readonly HomeModuleSpec[] | undefined;
  /** Null puts the default modules back. */
  save: (next: HomeModuleSpec[] | null) => void;
} {
  const qc = useQueryClient();
  const { data, isError } = useQuery({
    queryKey: HOME_LAYOUT_KEY,
    queryFn: () => api.homeLayoutGet(),
    staleTime: Infinity,
  });
  const { mutate } = useMutation({
    mutationFn: (next: HomeLayout | null) => api.homeLayoutSet(next),
    // The generic toast says it failed (useMutationErrorNotifier).
    onError: () => qc.invalidateQueries({ queryKey: HOME_LAYOUT_KEY }),
  });
  const save = useCallback(
    (next: HomeModuleSpec[] | null) => {
      // Shown at once: the next change starts from this one.
      qc.setQueryData(HOME_LAYOUT_KEY, next);
      mutate(next);
    },
    [qc, mutate],
  );
  return {
    modules: data ?? (data === null || isError ? DEFAULT_LAYOUT : undefined),
    save,
  };
}

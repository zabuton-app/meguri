// Whether Home is in the rail, and started on. Main keeps them (it lists the
// workspaces and picks the one at startup); only Settings changes them.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/ipc/client";
import type { HomeSettings } from "@/ipc/types";

const HOME_SETTINGS_KEY = ["home_settings"] as const;

export function useHomeSettings(): {
  /** Undefined until read. */
  settings: HomeSettings | undefined;
  set: (patch: Partial<HomeSettings>) => void;
} {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: HOME_SETTINGS_KEY,
    queryFn: () => api.homeSettingsGet(),
    staleTime: Infinity,
  });
  const { mutate } = useMutation({
    mutationFn: (patch: Partial<HomeSettings>) => api.homeSettingsSet(patch),
    onSuccess: (stored) => qc.setQueryData(HOME_SETTINGS_KEY, stored),
  });
  return { settings: data, set: mutate };
}

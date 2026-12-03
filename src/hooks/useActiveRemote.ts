import type { AppStatus } from "@shared/ipc/schema";
import { useAppStatus } from "@/hooks/useAppStatus";

/** The peer workspace being viewed, or null while a local one is active. */
export function useActiveRemote(): AppStatus["remote"] | null {
  return useAppStatus().data?.remote ?? null;
}

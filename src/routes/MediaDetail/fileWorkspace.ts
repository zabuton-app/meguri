import { ALL_ID } from "@/ipc/client";
import {
  COLLECTION_ID_PREFIX,
  parseRemoteWorkspaceId,
  spansEveryWorkspace,
} from "@shared/workspaceIds";

/**
 * The workspace of the file a `/file/:id` route shows: "?ws=" (set by every
 * list/grid link, required in "All" and collection views), falling back to
 * the active workspace for single-workspace navigation. The Home/"All"/collection
 * sentinels (another PC's All too) are not resolvable workspaces, so they
 * fall back to "".
 * Shared by the detail and by Home, which marks the docked peek's file.
 */
export function fileWorkspaceId(
  wsParam: string | null,
  activeId: string | null | undefined,
): string {
  if (wsParam !== null) return wsParam;
  if (!activeId || spansEveryWorkspace(activeId)) return "";
  if (parseRemoteWorkspaceId(activeId)?.hostId === ALL_ID) return "";
  return activeId.startsWith(COLLECTION_ID_PREFIX) ? "" : activeId;
}

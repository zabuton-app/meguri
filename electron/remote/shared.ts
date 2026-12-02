import { ALL_ID } from "../../shared/workspaceIds.js";
import type { RemoteAccessConfig } from "../core/appConfig.js";

/** The workspace IDs a paired phone may reach: every registered workspace
 *  (never ALL_ID) when shareAll, else the checked ones that still exist. */
export function sharedIds(
  config: Pick<RemoteAccessConfig, "shareAll" | "sharedWorkspaceIds">,
  workspaces: readonly { id: string }[],
): string[] {
  const ids = workspaces.map((w) => w.id).filter((id) => id !== ALL_ID);
  if (config.shareAll) return ids;
  const checked = new Set(config.sharedWorkspaceIds);
  return ids.filter((id) => checked.has(id));
}

import type { WorkspaceInfo } from "@/ipc/types";
import { spansEveryWorkspace } from "@shared/workspaceIds";

/** The list with its real workspaces in the order of `ids`; Home and "All"
 *  are not reorderable and stay in front. */
export function withWorkspaceOrder(
  list: readonly WorkspaceInfo[],
  ids: readonly string[],
): WorkspaceInfo[] {
  const byId = new Map(list.map((w) => [w.id, w]));
  return [
    ...list.filter((w) => spansEveryWorkspace(w.id)),
    ...ids.map((id) => byId.get(id)).filter((w): w is WorkspaceInfo => !!w),
  ];
}

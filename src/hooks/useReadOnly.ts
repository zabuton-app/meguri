import { useActiveRemote } from "@/hooks/useActiveRemote";
import { isRemoteId } from "@/lib/remote";

/**
 * Whether editing is off: for a file, when its workspace is a paired PC's;
 * with no file, when a paired PC's workspace is the one open. Editing
 * controls are then not drawn at all, not drawn disabled.
 */
export function useReadOnly(workspaceId?: string | null): boolean {
  const remote = useActiveRemote();
  return workspaceId ? isRemoteId(workspaceId) : !!remote;
}

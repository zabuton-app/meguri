import { isRemoteId } from "@/lib/remote";

/** Whether the host can play the file: a video or audio file of one of the
 *  host's own workspaces (another PC's is not reachable this way), on a host
 *  that allows control. */
export function canPlayOnPc(
  host: { playbackControl: boolean } | null,
  file: { workspaceId: string; kind: string },
): boolean {
  return (
    !!host?.playbackControl &&
    !isRemoteId(file.workspaceId) &&
    (file.kind === "video" || file.kind === "audio")
  );
}

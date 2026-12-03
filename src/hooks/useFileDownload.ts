// Saving a paired PC's file to this one: what its files offer in place of the
// actions that would change them. Main asks where to save it and fetches it
// from that PC (peer_file_download); a cancelled dialog says nothing.
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/ipc/client";
import { useI18n } from "@/i18n/I18nProvider";

export interface DownloadTarget {
  /** The file's own workspace (`remote:<peer>:<hostId>`), never a host's All. */
  workspaceId: string;
  fileId: number;
  /** The file's name, offered in the save dialog. */
  name: string;
}

export function useFileDownload() {
  const { t } = useI18n();
  const download = useMutation({
    mutationFn: (target: DownloadTarget) => api.peerFileDownload(target),
    onSuccess: ({ saved }) => {
      if (saved) toast.success(t("remote.downloadSaved"));
    },
    meta: { reportsOwnError: true },
    onError: (e: unknown) =>
      toast.error(t("remote.downloadFailed"), {
        description: e instanceof Error ? e.message : String(e),
      }),
  });
  return { download: download.mutate, pending: download.isPending };
}

// The edits behind the favorite, rating and Watch Later controls: the desktop's
// buttons and the phone's file menu run the same ones.
// The file goes in with the variables: a control kept mounted while its fileId
// prop changes (the detail view's prev/next) would otherwise write, and patch
// the caches of, the file shown when the mutation runs (#258).
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { WATCH_LATER_ID } from "@shared/workspaceIds";
import { api } from "@/ipc/client";
import { useI18n } from "@/i18n/I18nProvider";
import {
  invalidateCollectionSearches,
  syncFileRowAcrossCaches,
} from "@/lib/queryCache";

interface Toggle {
  fileId: number;
  workspaceId: string;
  next: boolean;
}

export function useSetFavorite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: Toggle) =>
      api.fileSetFavorite(v.fileId, v.workspaceId, v.next),
    onSuccess: (_d, v) => {
      syncFileRowAcrossCaches(qc, v.workspaceId, v.fileId, {
        favorite: v.next ? 1 : 0,
      });
    },
  });
}

export function useSetRating() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { fileId: number; workspaceId: string; rating: number }) =>
      api.fileSetRating(v.fileId, v.workspaceId, v.rating),
    onSuccess: (_d, v) => {
      syncFileRowAcrossCaches(qc, v.workspaceId, v.fileId, {
        rating: v.rating,
      });
    },
  });
}

export function useSetWatchLater({
  deferListRefresh = false,
}: {
  /** Skip the collection-search invalidation, or do this instead of it; see
   *  WatchLaterButton. */
  deferListRefresh?: boolean | (() => void);
} = {}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: Toggle) =>
      v.next
        ? api.collectionAddFile(WATCH_LATER_ID, v.fileId, v.workspaceId)
        : api.collectionRemoveFile(WATCH_LATER_ID, v.fileId, v.workspaceId),
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: ["workspaces_list"] });
      // Membership changes only affect collection-scoped lists, not workspace lists.
      if (typeof deferListRefresh === "function") deferListRefresh();
      else if (!deferListRefresh) invalidateCollectionSearches(qc);
      toast.success(
        v.next ? t("watchLater.addedToast") : t("watchLater.removedToast"),
      );
    },
    meta: { reportsOwnError: true },
    onError: (error: unknown) => {
      toast.error(t("watchLater.actionFailed"), {
        description: error instanceof Error ? error.message : String(error),
      });
    },
  });
}

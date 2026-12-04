import { useCallback, useEffect, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Clock, Folder, Star } from "lucide-react";
import {
  ALL_ID,
  WATCH_LATER_ID,
  collectionIdOf,
  collectionTarget,
} from "@shared/workspaceIds";
import { api } from "@/ipc/client";
import { useI18n } from "@/i18n/I18nProvider";
import { Panel, PhoneFrame, SCREEN_SCROLL, ScreenPanel } from "./Frame";

export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-start gap-4">
      <p role="alert">{t("phone.loadFailed")}</p>
      <button
        type="button"
        onClick={onRetry}
        className="min-h-11 rounded-xl bg-primary px-3 text-primary-foreground"
      >
        {t("phone.retry")}
      </button>
    </div>
  );
}

export function Loading() {
  const { t } = useI18n();
  return <p className="text-muted">{t("phone.loading")}</p>;
}

/** What the phone can open: a shared workspace, All, or a collection. */
export interface Entry {
  /** What the phone keeps as its selection: a workspace ID, or `collection:<id>`. */
  id: string;
  label: string;
  emoji?: string;
  /** Collections only. */
  count?: number;
}

/** The host's workspaces, then its collections (Watch Later first). */
export function useEntries() {
  const { t } = useI18n();
  return useQuery({
    queryKey: ["workspaces_list"],
    queryFn: api.workspacesList,
    select: useCallback(
      (d: Awaited<ReturnType<typeof api.workspacesList>>): Entry[] => [
        ...d.workspaces.map((w) => ({
          id: w.id,
          label: w.label,
          emoji: w.emoji,
        })),
        ...d.collections.map((c) => ({
          id: collectionTarget(c.id),
          label: c.id === WATCH_LATER_ID ? t("watchLater.name") : c.name,
          emoji: c.emoji,
          count: c.items.length,
        })),
      ],
      [t],
    ),
  });
}

/** The icon of an entry that has no emoji of its own. */
export function entryIcon(id: string, className: string): ReactNode {
  if (id === ALL_ID) return <Star className={className} aria-hidden />;
  if (id === collectionTarget(WATCH_LATER_ID))
    return <Clock className={className} aria-hidden />;
  if (collectionIdOf(id) !== null)
    return <Folder className={className} aria-hidden />;
  return null;
}

export function WorkspacePicker({
  onSelect,
  pickFirst = false,
}: {
  onSelect: (id: string) => void;
  /** Take the first shared workspace instead of asking (the tablet, whose
   *  rail switches between them). */
  pickFirst?: boolean;
}) {
  const { t } = useI18n();
  const q = useEntries();
  // Collections are listed too (Watch Later always is when anything is
  // shared), so this only fires for a single entry, not just a single workspace.
  const auto =
    q.data?.length === 1 || (pickFirst && q.data?.length) ? q.data[0].id : null;
  useEffect(() => {
    if (auto) onSelect(auto);
  }, [auto, onSelect]);

  if (q.isError && !q.data)
    return (
      <ScreenPanel>
        <LoadFailed onRetry={() => void q.refetch()} />
      </ScreenPanel>
    );
  if (!q.data || auto)
    return (
      <ScreenPanel>
        <Loading />
      </ScreenPanel>
    );
  if (q.data.length === 0)
    return (
      <PhoneFrame>
        <Panel className="p-4">
          <p>{t("phone.nothingShared")}</p>
        </Panel>
      </PhoneFrame>
    );
  return (
    <PhoneFrame>
      <Panel className={`flex flex-col gap-4 p-4 ${SCREEN_SCROLL}`}>
        <h1 className="text-lg font-semibold">{t("phone.chooseWorkspace")}</h1>
        {q.data.map((w) => (
          <button
            key={w.id}
            type="button"
            onClick={() => onSelect(w.id)}
            className="min-h-11 rounded-xl bg-surface px-3 text-left"
          >
            {w.id === ALL_ID ? (
              <span className="flex items-center gap-2">
                <Star className="size-4" aria-hidden />
                {t("workspace.all")}
              </span>
            ) : w.count !== undefined ? (
              <span className="flex items-center gap-2">
                {w.emoji ? w.emoji : entryIcon(w.id, "size-4")}
                <span className="min-w-0 flex-1 truncate">{w.label}</span>
                <span className="text-muted">{w.count}</span>
              </span>
            ) : (
              <>
                {w.emoji ? `${w.emoji} ` : ""}
                {w.label}
              </>
            )}
          </button>
        ))}
      </Panel>
    </PhoneFrame>
  );
}

import { useCallback, useEffect, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Clock, Folder, Layers, Star } from "lucide-react";
import {
  ALL_ID,
  WATCH_LATER_ID,
  collectionIdOf,
  collectionTarget,
  parseRemoteWorkspaceId,
} from "@shared/workspaceIds";
import type { SharedPeer } from "@shared/ipc/schema";
import { api } from "@/ipc/client";
import { useI18n, type TFunc } from "@/i18n/I18nProvider";
import { remoteCollectionId, statusText } from "@/lib/remote";
import { Panel, PhoneFrame, SCREEN_SCROLL, ScreenPanel } from "./Frame";

export function LoadFailed({
  onRetry,
  message,
}: {
  onRetry: () => void;
  /** In place of the generic text, e.g. naming another PC that failed. */
  message?: string;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-start gap-4">
      <p role="alert">{message ?? t("phone.loadFailed")}</p>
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
  /** The name of the other PC it is on; absent for the host's own. */
  pc?: string;
}

/** An entry's name for a header: another PC's entries name the PC first, as
 *  the desktop's header chip does. */
export function entryLabel(entry: Entry): string {
  return entry.pc ? `${entry.pc} › ${entry.label}` : entry.label;
}

type List = Awaited<ReturnType<typeof api.workspacesList>>;
const LIST_QUERY = {
  queryKey: ["workspaces_list"],
  queryFn: api.workspacesList,
};

/** The host's All, its collections (Watch Later first), then its
 *  workspaces, in the rail's order (#875). */
export function useEntries() {
  const { t } = useI18n();
  return useQuery({
    ...LIST_QUERY,
    select: useCallback(
      (d: List): Entry[] => {
        const workspaces = d.workspaces.map((w) => ({
          id: w.id,
          label: w.label,
          emoji: w.emoji,
        }));
        return [
          ...workspaces.filter((w) => w.id === ALL_ID),
          ...[
            ...d.collections.filter((c) => c.id === WATCH_LATER_ID),
            ...d.collections.filter((c) => c.id !== WATCH_LATER_ID),
          ].map((c) => ({
            id: collectionTarget(c.id),
            label: c.id === WATCH_LATER_ID ? t("watchLater.name") : c.name,
            emoji: c.emoji,
            count: c.items.length,
          })),
          ...workspaces.filter((w) => w.id !== ALL_ID),
        ];
      },
      [t],
    ),
  });
}

export interface PeerEntries {
  peer: SharedPeer;
  /** Its All, collections (Watch Later first), then workspaces, as in its
   *  rail group. */
  entries: Entry[];
}

function peerEntries(peer: SharedPeer, t: TFunc): Entry[] {
  const pc = peer.name;
  const isWatchLater = (id: string) =>
    remoteCollectionId(id) === WATCH_LATER_ID;
  return [
    ...(peer.allId ? [{ id: peer.allId, label: t("workspace.all"), pc }] : []),
    ...[
      ...peer.collections.filter((c) => isWatchLater(c.id)),
      ...peer.collections.filter((c) => !isWatchLater(c.id)),
    ].map((c) => ({
      id: c.id,
      // Stored in English on the PC: shown in the UI's language.
      label: isWatchLater(c.id) ? t("watchLater.name") : c.name,
      emoji: c.emoji,
      count: c.count,
      pc,
    })),
    ...peer.workspaces.map((w) => ({
      id: w.id,
      label: w.name,
      emoji: w.emoji,
      pc,
    })),
  ];
}

/** The other PCs the host is connected to, from the same query. */
export function usePeerEntries() {
  const { t } = useI18n();
  return useQuery({
    ...LIST_QUERY,
    select: useCallback(
      (d: List): PeerEntries[] =>
        (d.peers ?? []).map((peer) => ({
          peer,
          entries: peerEntries(peer, t),
        })),
      [t],
    ),
  });
}

/** The icon of an entry that has no emoji of its own. */
export function entryIcon(id: string, className: string): ReactNode {
  // Another PC's entries look like the host's, except its All: the desktop
  // group and the tablet rail show that as Layers.
  const remote = parseRemoteWorkspaceId(id);
  id = remote?.hostId ?? id;
  if (id === ALL_ID)
    return remote ? (
      <Layers className={className} aria-hidden />
    ) : (
      <Star className={className} aria-hidden />
    );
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
  const { t, lang } = useI18n();
  const q = useEntries();
  const peers = usePeerEntries().data;
  const peerCount = peers?.reduce((n, p) => n + p.entries.length, 0) ?? 0;
  // Collections are listed too (Watch Later always is when anything is
  // shared), so this only fires for a single entry, not just a single
  // workspace. Always one of the host's own: another PC may be offline.
  // The tablet opens a workspace (All first), not a collection, which the
  // rail's order would otherwise put first.
  const firstWorkspace =
    q.data?.find((e) => collectionIdOf(e.id) === null) ?? q.data?.[0];
  const auto =
    (q.data?.length === 1 && peerCount === 0) || (pickFirst && q.data?.length)
      ? (firstWorkspace?.id ?? null)
      : null;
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
  if (q.data.length === 0 && peerCount === 0)
    return (
      <PhoneFrame>
        <Panel className="p-4">
          <p>{t("phone.nothingShared")}</p>
        </Panel>
      </PhoneFrame>
    );
  const entry = (w: Entry) => (
    <button
      key={w.id}
      type="button"
      onClick={() => onSelect(w.id)}
      className="min-h-11 rounded-xl bg-surface px-3 text-left"
    >
      {(parseRemoteWorkspaceId(w.id)?.hostId ?? w.id) === ALL_ID ? (
        <span className="flex items-center gap-2">
          {entryIcon(w.id, "size-4")}
          {t("workspace.all")}
        </span>
      ) : w.count !== undefined ? (
        <span className="flex items-center gap-2">
          {w.emoji ? w.emoji : entryIcon(w.id, "size-4")}
          <span className="min-w-0 flex-1 truncate">{w.label}</span>
          <span className="text-muted">{w.count.toLocaleString(lang)}</span>
        </span>
      ) : (
        <>
          {w.emoji ? `${w.emoji} ` : ""}
          {w.label}
        </>
      )}
    </button>
  );
  return (
    <PhoneFrame>
      <Panel className={`flex flex-col gap-4 p-4 ${SCREEN_SCROLL}`}>
        <h1 className="text-lg font-semibold">{t("phone.chooseWorkspace")}</h1>
        {q.data.map(entry)}
        {peers?.map(({ peer, entries }) => (
          <section key={peer.id} className="flex flex-col gap-4">
            <h2 className="flex items-baseline gap-2 pt-2 font-semibold">
              <span className="min-w-0 truncate">{peer.name}</span>
              <span className="shrink-0 text-sm font-normal text-muted">
                {statusText(t, peer.status)}
              </span>
            </h2>
            {entries.map(entry)}
          </section>
        ))}
      </Panel>
    </PhoneFrame>
  );
}

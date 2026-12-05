import {
  ALL_ID,
  collectionIdOf,
  parseRemoteWorkspaceId,
  REMOTE_PREFIX,
  WATCH_LATER_ID,
} from "@shared/workspaceIds";
import type { AppStatus, PeerStatus } from "@shared/ipc/schema";
import type { TFunc } from "@/i18n/I18nProvider";

/** True for the ID of a peer's workspace (a well-formed `remote:` ID). */
export function isRemoteId(id: string | null | undefined): boolean {
  return !!id && id.startsWith(REMOTE_PREFIX) && !!parseRemoteWorkspaceId(id);
}

/** The host's collection ID when `workspaceId` is a peer's collection, else null. */
export function remoteCollectionId(
  workspaceId: string | null | undefined,
): string | null {
  const parsed = workspaceId ? parseRemoteWorkspaceId(workspaceId) : null;
  return parsed ? collectionIdOf(parsed.hostId) : null;
}

/** The open remote workspace's name for display: the router names a host's
 *  All in English and the host stores Watch Later's name in English, so those
 *  two are translated here. */
export function remoteWorkspaceName(
  remote: NonNullable<AppStatus["remote"]>,
  workspaceId: string | null | undefined,
  t: TFunc,
): string {
  const parsed = workspaceId ? parseRemoteWorkspaceId(workspaceId) : null;
  if (parsed?.hostId === ALL_ID) return t("workspace.all");
  if (remoteCollectionId(workspaceId) === WATCH_LATER_ID)
    return t("watchLater.name");
  return remote.workspace;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function graphemes(s: string): string[] {
  return Array.from(segmenter.segment(s), (x) => x.segment);
}

/** Up to two characters for a peer's avatar: the first letters of the first
 *  two words, else the first two characters. An emoji counts as one. */
export function peerInitials(name: string): string {
  const words = name.split(/[\s_-]+/).filter(Boolean);
  if (words.length === 0) return "?";
  const chars =
    words.length >= 2
      ? words.slice(0, 2).map((w) => graphemes(w)[0])
      : graphemes(words[0]).slice(0, 2);
  return chars.join("").toLocaleUpperCase();
}

export type PeerTone = "ok" | "offline" | "error" | "old" | "checking";

/** One tone per status so the rail dot, header chip and settings list agree. */
export function peerStatusTone(status: PeerStatus): PeerTone {
  switch (status) {
    case "online":
      return "ok";
    case "offline":
      return "offline";
    case "unauthorized":
    case "cert_changed":
      return "error";
    case "host_old":
    case "client_old":
      return "old";
    case "checking":
      return "checking";
  }
}

/** A PC's status in words, for the rail's tooltip and the phone's picker and messages. */
export function statusText(t: TFunc, status: PeerStatus): string {
  switch (status) {
    case "online":
      return t("workspace.peerOnline");
    case "offline":
      return t("workspace.peerOffline");
    case "checking":
      return t("settings.peerChecking");
    case "unauthorized":
      return t("settings.peerUnauthorized");
    case "cert_changed":
      return t("settings.peerCertChanged");
    case "host_old":
      return t("settings.peerHostOld");
    case "client_old":
      return t("settings.peerClientOld");
  }
}

/** Text colour per tone, for status lines. */
export const PEER_TONE_TEXT: Record<PeerTone, string> = {
  ok: "text-success",
  offline: "text-warn",
  error: "text-error",
  old: "text-accent2",
  checking: "text-muted",
};

/** Fill per tone, for status dots. */
export const PEER_TONE_DOT: Record<PeerTone, string> = {
  ok: "bg-success",
  offline: "bg-warn",
  error: "bg-error",
  old: "bg-accent2",
  checking: "bg-muted",
};

/** The labels worth showing on rows: all of them when more than one local
 *  workspace exists (the list always holds the virtual "All" entry, so > 2),
 *  otherwise only the peers' — a remote row always names its PC. */
export function visibleWorkspaceLabels(
  labels: Map<string, string>,
): Map<string, string> {
  let local = 0;
  for (const id of labels.keys()) if (!isRemoteId(id)) local++;
  if (local > 2) return labels;
  return new Map([...labels].filter(([id]) => isRemoteId(id)));
}

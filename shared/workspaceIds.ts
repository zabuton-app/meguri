/** Sentinel workspace ID for the virtual "All" (cross-workspace) view. */
export const ALL_ID = "__all__";

/** Sentinel workspace ID for Home, whose modules draw on every workspace. */
export const HOME_ID = "__home__";

/** Whether `id` is a virtual workspace over every registered one: "All" or Home. */
export function spansEveryWorkspace(id: string | null | undefined): boolean {
  return id === ALL_ID || id === HOME_ID;
}

/** Prefix that marks an active-target string as a user collection. */
export const COLLECTION_ID_PREFIX = "collection:";

/**
 * ID of the built-in "Watch Later" collection. Unlike user collections (whose IDs
 * are random UUIDs) this one is a fixed constant: it is seeded on config load and
 * both processes need to address it without looking it up by name.
 */
export const WATCH_LATER_ID = "watch-later";

/** Build the active-target string for a collection (passed to workspaceSwitch). */
export function collectionTarget(id: string): string {
  return `${COLLECTION_ID_PREFIX}${id}`;
}

/**
 * Cap on a workspace or collection id crossing IPC.
 *
 * Real ids are short and generated: a workspace id is a 16-character path hash
 * (Workspaces.idFor), and a collection id is a random UUID or `watch-later`.
 * The cap leaves room for a remote collection ID (`remote:` + UUID +
 * `:collection:` + UUID, 91 characters).
 * The cap is not there to validate the format — main resolves an id against the
 * ids it actually holds — but so an id-shaped string cannot be used to hand the
 * main process an arbitrary amount of data.
 */
export const MAX_WORKSPACE_ID = 128;

/** Prefix of the ID of a workspace shared by another Meguri (a peer). */
export const REMOTE_PREFIX = "remote:";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOWER_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HEX_RE = /^[0-9a-f]+$/;

/** Whether `id` can be a collection's ID: the fixed Watch Later constant or a
 *  lowercase UUID (user collections are made with `randomUUID`). */
export function isCollectionId(id: string): boolean {
  return id === WATCH_LATER_ID || LOWER_UUID_RE.test(id);
}

/** The collection ID of a `collection:<id>` target; null for anything else. */
export function collectionIdOf(target: string): string | null {
  return target.startsWith(COLLECTION_ID_PREFIX)
    ? target.slice(COLLECTION_ID_PREFIX.length)
    : null;
}

/** ID of a peer's workspace (`hostId` is the peer's own ID, `ALL_ID`, or a collection target). */
export function remoteWorkspaceId(peerId: string, hostId: string): string {
  return `${REMOTE_PREFIX}${peerId}:${hostId}`;
}

/** Split a remote workspace ID; null when `id` is not a well-formed one. */
export function parseRemoteWorkspaceId(
  id: string,
): { peerId: string; hostId: string } | null {
  if (!id.startsWith(REMOTE_PREFIX)) return null;
  const rest = id.slice(REMOTE_PREFIX.length);
  const sep = rest.indexOf(":");
  if (sep < 0) return null;
  const peerId = rest.slice(0, sep);
  const hostId = rest.slice(sep + 1);
  if (!UUID_RE.test(peerId)) return null;
  const collectionId = collectionIdOf(hostId);
  if (collectionId !== null) {
    if (!isCollectionId(collectionId)) return null;
  } else if (hostId !== ALL_ID && !HEX_RE.test(hostId)) return null;
  return { peerId, hostId };
}

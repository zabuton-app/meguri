import type { UserCollection } from "../../shared/ipc/schema.js";
import {
  WATCH_LATER_ID,
  spansEveryWorkspace,
} from "../../shared/workspaceIds.js";
import type { RemoteAccessConfig } from "../core/appConfig.js";
import type { UserCollectionConfig } from "../core/collectionStore.js";
import type { OrderedRef } from "../core/crossWorkspace.js";

/** The workspace IDs a paired phone may reach: every registered workspace
 *  (never ALL_ID or HOME_ID) when shareAll, else the checked ones that still exist. */
export function sharedIds(
  config: Pick<RemoteAccessConfig, "shareAll" | "sharedWorkspaceIds">,
  workspaces: readonly { id: string }[],
): string[] {
  const ids = workspaces
    .map((w) => w.id)
    .filter((id) => !spansEveryWorkspace(id));
  if (config.shareAll) return ids;
  const checked = new Set(config.sharedWorkspaceIds);
  return ids.filter((id) => checked.has(id));
}

/** A collection's items inside the shared workspaces; null when the
 *  collection is not listed to a phone: it has none (Watch Later is listed
 *  even empty, but not when nothing is shared). Computed per call. */
function listedItems(
  collection: UserCollectionConfig,
  shared: readonly string[],
): UserCollectionConfig["items"] | null {
  if (shared.length === 0) return null;
  const set = new Set(shared);
  const items = collection.items.filter((i) => set.has(i.workspaceId));
  return items.length > 0 || collection.id === WATCH_LATER_ID ? items : null;
}

/** The host's collections as a phone sees them: only files in shared
 *  workspaces, host order kept, never the active one. */
export function sharedCollections(
  collections: readonly UserCollectionConfig[],
  shared: readonly string[],
): UserCollection[] {
  return collections.flatMap((c) => {
    const items = listedItems(c, shared);
    return items
      ? [
          {
            ...c,
            items,
            active: false,
            locked: c.locked === true,
            // updatedAt also moves for items in unshared workspaces, which
            // would tell a phone that something unshared changed.
            updatedAt: c.createdAt,
          },
        ]
      : [];
  });
}

/** The shared files of a listed collection in its order; null when the
 *  collection is not listed. */
export function collectionRefs(
  collections: readonly UserCollectionConfig[],
  collectionId: string,
  shared: readonly string[],
): OrderedRef[] | null {
  const c = collections.find((x) => x.id === collectionId);
  const items = c ? listedItems(c, shared) : null;
  return items
    ? items.map(({ workspaceId, fileId, position }) => ({
        workspaceId,
        fileId,
        position,
      }))
    : null;
}

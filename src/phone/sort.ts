// The order a library shows its files in. A workspace keeps the choice on the
// phone, as it keeps the view mode; a collection opens in its own order, and a
// change lasts only until you leave it.
import { useCallback, useState } from "react";
import { collectionIdOf } from "@shared/workspaceIds";
import { MANUAL_SORT, defaultSortDir } from "@shared/sortDir";
import { remoteCollectionId } from "@/lib/remote";

export type SortDir = "asc" | "desc";

export interface Sort {
  /** One of {@link PHONE_SORTS}, or the manual order of a collection. */
  sort: string;
  /** Follows from the sort when it is picked; manual order has no direction. */
  dir?: SortDir;
}

/**
 * The sorts the phone offers, in the order its panel lists them. The desktop's
 * "Last viewed" and "File hash" are left out; "btime" is its "Created date".
 */
export const PHONE_SORTS = ["added", "name", "captured", "btime", "rating"];

/** Picking a sort starts it in its usual direction, as on the desktop. */
export function pickSort(sort: string): Sort {
  return sort === MANUAL_SORT ? { sort } : { sort, dir: defaultSortDir(sort) };
}

const KEY = "meguri-phone-sort";
const DEFAULT: Sort = pickSort("added");

const isDir = (v: unknown): v is SortDir => v === "asc" || v === "desc";

/** Every workspace's choice, by workspace ID. */
function load(): Record<string, Sort> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (!stored || typeof stored !== "object") return {};
    const out: Record<string, Sort> = {};
    for (const [id, value] of Object.entries(
      stored as Record<string, unknown>,
    )) {
      const choice = value as Partial<Sort> | null;
      if (!choice || typeof choice.sort !== "string") continue;
      out[id] = {
        sort: choice.sort,
        dir: isDir(choice.dir) ? choice.dir : undefined,
      };
    }
    return out;
  } catch {
    return {};
  }
}

function save(workspaceId: string, choice: Sort): void {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({ ...load(), [workspaceId]: choice }),
    );
  } catch {
    // Storage may be blocked; the choice then lasts until reload.
  }
}

/** Whether the library is a collection, which has an order of its own. */
export function isCollection(workspaceId: string): boolean {
  return (
    collectionIdOf(workspaceId) !== null ||
    remoteCollectionId(workspaceId) !== null
  );
}

export function usePhoneSort(
  workspaceId: string,
): [Sort, (choice: Sort) => void] {
  const collection = isCollection(workspaceId);
  const [choice, setChoice] = useState<Sort>(() =>
    collection ? pickSort(MANUAL_SORT) : (load()[workspaceId] ?? DEFAULT),
  );
  const set = useCallback(
    (next: Sort) => {
      setChoice(next);
      // A collection opens in its own order whatever was picked in it before,
      // so only the other libraries keep a choice on the phone.
      if (!collection) save(workspaceId, next);
    },
    [collection, workspaceId],
  );
  return [choice, set];
}

// Sort-key → translated label. Lives in lib/ because both the filter bar and the
// condition derivation need it, and neither should reach into a route's utils.
import type { TFunc } from "@/i18n/I18nProvider";
import type { TranslationKey } from "@/i18n/locales/ja";
import { MANUAL_SORT } from "@shared/sortDir";

// "added" is the id order. The search also takes ADDED_AT, which the picker
// offers only while it is in use (see sortPickerKeys).
export const SORT_KEYS: Record<string, TranslationKey> = {
  added: "sort.added",
  manual: "sort.manual",
  name: "sort.name",
  rating: "sort.rating",
  captured: "sort.captured",
  btime: "filter.btime",
  accessed: "sort.accessed",
  hash: "sort.hash",
};

/** When the file entered the library: the timeline's added axis, and the order
 *  of Home's Favorites. "added" says nearly the same within a workspace, so the
 *  picker does not offer both. */
const ADDED_AT = "addedAt";

/** The label of a sort key; undefined for one unknown here. */
export function sortLabelKey(sort: string): TranslationKey | undefined {
  return sort === ADDED_AT ? "filter.addedAt" : SORT_KEYS[sort];
}

/** The sorts the picker offers: the manual order where there is one, and the
 *  added date while it is the sort in use, so the picker can show it. */
export function sortPickerKeys(
  current: string,
  manualSortAvailable: boolean,
): string[] {
  const keys = Object.keys(SORT_KEYS).filter(
    (key) => key !== MANUAL_SORT || manualSortAvailable,
  );
  return current === ADDED_AT ? [...keys, ADDED_AT] : keys;
}

export function sortLabel(t: TFunc, s: string): string {
  const key = sortLabelKey(s);
  return t("filter.sortLabel", { label: key ? t(key) : s });
}

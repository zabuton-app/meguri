// Why Discovery picked a file (#770): the factor of its weight that raised the
// odds most. Shared by the main process, which computes it, and the renderer,
// which shows it as a chip on the card.

/**
 * - neverOpened: the file's details were never opened
 * - notOpened: not opened for over a month (`months` says how long)
 * - staleFavorite: a favorite (or rated 4+) not opened for over a month
 * - favorite: a favorite (or rated 4+) opened within the last month
 * - opened: opened `days` whole days ago, in the `recent` order (#889)
 */
export const DISCOVER_REASON_KINDS = [
  "neverOpened",
  "notOpened",
  "staleFavorite",
  "favorite",
  "opened",
] as const;
export type DiscoverReasonKind = (typeof DISCOVER_REASON_KINDS)[number];

/**
 * How Discovery orders its picks: `forgotten` leans towards files not opened
 * for a while (the weighting above), `random` is a plain uniform draw for when
 * the user wants recent favorites to come up as often as anything else, and
 * `recent` draws only among files opened within the last RECENT_DAYS (#889).
 * The first is the default.
 */
export const DISCOVER_ORDERS = ["forgotten", "random", "recent"] as const;
export type DiscoverOrder = (typeof DISCOVER_ORDERS)[number];

/** Until this many days after opening, a file is "opened recently": less
 *  likely in `forgotten`, the only kind of file in `recent`. */
export const RECENT_DAYS = 30;

/** Most files one files_random call can name as already shown this session;
 *  the renderer keeps only the latest this many. */
export const DISCOVER_SHOWN_MAX = 2000;

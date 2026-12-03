// Why Discovery picked a file (#770): the factor of its weight that raised the
// odds most. Shared by the main process, which computes it, and the renderer,
// which shows it as a chip on the card.

/**
 * - neverOpened: the file's details were never opened
 * - notOpened: not opened for over a month (`months` says how long)
 * - staleFavorite: a favorite (or rated 4+) not opened for over a month
 * - favorite: a favorite (or rated 4+) opened within the last month
 */
export const DISCOVER_REASON_KINDS = [
  "neverOpened",
  "notOpened",
  "staleFavorite",
  "favorite",
] as const;
export type DiscoverReasonKind = (typeof DISCOVER_REASON_KINDS)[number];

/** Most files one files_random call can name as already shown this session;
 *  the renderer keeps only the latest this many. */
export const DISCOVER_SHOWN_MAX = 2000;

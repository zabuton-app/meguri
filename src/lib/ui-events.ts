const OPEN_COMMAND_MENU = "meguri:open-command-menu";
const OPEN_HELP = "meguri:open-help";
const OPEN_SHORTCUTS = "meguri:open-shortcuts";
const APPLY_TAG_FILTER = "meguri:apply-tag-filter";
const HIGHLIGHT_SEARCH_TOKEN = "meguri:highlight-search-token";

export function openCommandMenu() {
  window.dispatchEvent(new Event(OPEN_COMMAND_MENU));
}

export function openHelp() {
  window.dispatchEvent(new Event(OPEN_HELP));
}

export function openShortcuts() {
  window.dispatchEvent(new Event(OPEN_SHORTCUTS));
}

export function onOpenCommandMenu(listener: () => void) {
  window.addEventListener(OPEN_COMMAND_MENU, listener);
  return () => window.removeEventListener(OPEN_COMMAND_MENU, listener);
}

export function onOpenHelp(listener: () => void) {
  window.addEventListener(OPEN_HELP, listener);
  return () => window.removeEventListener(OPEN_HELP, listener);
}

export function onOpenShortcuts(listener: () => void) {
  window.addEventListener(OPEN_SHORTCUTS, listener);
  return () => window.removeEventListener(OPEN_SHORTCUTS, listener);
}

/**
 * Ask the library — which stays mounted underneath every child-route modal — to
 * AND these search-box tokens (`tag:beach`, `tag:4k`) into its query. Home owns
 * `filter` as local state, so a modal cannot set it directly.
 */
export function applyTagFilter(tokens: string[]) {
  window.dispatchEvent(
    new CustomEvent<string[]>(APPLY_TAG_FILTER, { detail: tokens }),
  );
}

export function onApplyTagFilter(listener: (tokens: string[]) => void) {
  const handler = (e: Event) => listener((e as CustomEvent<string[]>).detail);
  window.addEventListener(APPLY_TAG_FILTER, handler);
  return () => window.removeEventListener(APPLY_TAG_FILTER, handler);
}

const SEARCH_LIBRARY = "meguri:search-library";

/**
 * Ask the library to search for exactly these search-box tokens (`yoga|ヨガ`),
 * in place of whatever its search box holds. Unlike {@link applyTagFilter} this
 * starts a search rather than narrowing one: asked twice for two different
 * things, the second must not be ANDed onto the first and come back empty.
 * The other filters (kind, rating, folder…) are left as they are.
 */
export function searchLibrary(tokens: string[]) {
  window.dispatchEvent(
    new CustomEvent<string[]>(SEARCH_LIBRARY, { detail: tokens }),
  );
}

export function onSearchLibrary(listener: (tokens: string[]) => void) {
  const handler = (e: Event) => listener((e as CustomEvent<string[]>).detail);
  window.addEventListener(SEARCH_LIBRARY, handler);
  return () => window.removeEventListener(SEARCH_LIBRARY, handler);
}

const SHOW_MATCHING_FILES = "meguri:show-matching-files";

/**
 * Ask the library to show every file these tokens find (`hash:…`): like
 * {@link searchLibrary}, but the other filters and the folder browsed are
 * cleared too, as the files asked for may sit outside them. The sort stays.
 */
export function showMatchingFiles(tokens: string[]) {
  window.dispatchEvent(
    new CustomEvent<string[]>(SHOW_MATCHING_FILES, { detail: tokens }),
  );
}

export function onShowMatchingFiles(listener: (tokens: string[]) => void) {
  const handler = (e: Event) => listener((e as CustomEvent<string[]>).detail);
  window.addEventListener(SHOW_MATCHING_FILES, handler);
  return () => window.removeEventListener(SHOW_MATCHING_FILES, handler);
}

/**
 * Point at the chip a token already occupies in the search box.
 *
 * Clicking a tag that is already a condition changes nothing, so without this it
 * reads as a dead click. Highlighting the chip answers the actual question —
 * "is this already on?" — and leaves it armed for Delete.
 */
export function highlightSearchToken(token: string) {
  window.dispatchEvent(
    new CustomEvent<string>(HIGHLIGHT_SEARCH_TOKEN, { detail: token }),
  );
}

export function onHighlightSearchToken(listener: (token: string) => void) {
  const handler = (e: Event) => listener((e as CustomEvent<string>).detail);
  window.addEventListener(HIGHLIGHT_SEARCH_TOKEN, handler);
  return () => window.removeEventListener(HIGHLIGHT_SEARCH_TOKEN, handler);
}

const SHOW_FOLDER = "meguri:show-folder";

export interface ShowFolderRequest {
  workspaceId: string;
  /** "/"-separated folder path inside the workspace ("" is the root). */
  path: string;
}

/**
 * Ask the library to browse one folder of a workspace by folder — switching to
 * that workspace first when another is active. Like applyTagFilter, this is how
 * a child-route modal reaches the list's own state.
 */
export function showFolderInLibrary(request: ShowFolderRequest) {
  window.dispatchEvent(
    new CustomEvent<ShowFolderRequest>(SHOW_FOLDER, { detail: request }),
  );
}

export function onShowFolderInLibrary(
  listener: (request: ShowFolderRequest) => void,
) {
  const handler = (e: Event) =>
    listener((e as CustomEvent<ShowFolderRequest>).detail);
  window.addEventListener(SHOW_FOLDER, handler);
  return () => window.removeEventListener(SHOW_FOLDER, handler);
}

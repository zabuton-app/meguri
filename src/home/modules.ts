// Home's modules. Each pairs a query (which files) with a view (how they are
// arranged) at a place on a grid of four columns; queries and views know
// nothing of each other.
import type { HomeModule, SearchQuery } from "@/ipc/types";
import type { TranslationKey } from "@/i18n/locales/ja";
import type { HOME_QUERY_IDS } from "@shared/ipc/schema";
import { HOME_ID } from "@shared/workspaceIds";

export type HomeModuleSpec = HomeModule;
export type HomeViewId = HomeModule["view"];
/** A built-in query, or "saved:" and the ID of a smart collection. */
export type HomeQueryId = HomeModule["query"];
export type BuiltInQuery = (typeof HOME_QUERY_IDS)[number];

/** The most files a query asks for: enough for the tallest module. */
export const HOME_QUERY_LIMIT = 60;

export const DEFAULT_LAYOUT: readonly HomeModuleSpec[] = [
  {
    id: "suggestions",
    query: "suggestions",
    view: "wall",
    x: 0,
    y: 0,
    w: 4,
    h: 2,
  },
  {
    id: "continue",
    query: "continue",
    view: "carousel",
    x: 0,
    y: 2,
    w: 2,
    h: 1,
  },
  {
    id: "favorites",
    query: "favorites",
    view: "carousel",
    x: 2,
    y: 2,
    w: 2,
    h: 1,
  },
  { id: "opened", query: "opened", view: "grid", x: 0, y: 3, w: 4, h: 1 },
];

/** What each query searches for, which is also what its "See all" opens.
 *  Suggestions are drawn rather than searched for: null. */
export const QUERY_FILTERS: Record<BuiltInQuery, SearchQuery | null> = {
  suggestions: null,
  continue: { inProgress: true, sort: "accessed", sortDir: "desc" },
  // When a file became a favorite is not recorded: the newest in the library.
  favorites: { favorite: true, sort: "addedAt", sortDir: "desc" },
  opened: { sort: "accessed", sortDir: "desc" },
  added: { sort: "addedAt", sortDir: "desc" },
  music: { kinds: ["audio"], sort: "accessed", sortDir: "desc" },
};

export const QUERY_TITLES: Record<BuiltInQuery, TranslationKey> = {
  suggestions: "home.query.suggestions",
  continue: "home.query.continue",
  favorites: "home.query.favorites",
  opened: "home.query.opened",
  added: "home.query.added",
  music: "home.query.music",
};

/** Under "files_random", so the cache helpers patch these rows too, but apart
 *  from Discovery's own queue over the same workspaces. */
export const SUGGESTIONS_KEY = ["files_random", HOME_ID, "home"] as const;

/** The workspaces whose folder could not be read by their last scan. */
export const UNREADABLE_KEY = ["scan_unreadable_workspaces"] as const;

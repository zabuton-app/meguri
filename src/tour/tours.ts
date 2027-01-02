// Guided tours, defined as data. A step points at the element carrying
// `data-tour="<target>"` and names the i18n keys for what the pet says there.
// How to add one: docs/tours.md.

// Relative, so that the E2E tests can read the tours too.
import type { TranslationKey } from "../i18n/locales/ja";

export interface TourStep {
  /**
   * The `data-tour` value of the element to highlight. Point at something that
   * is there as soon as the screen opens (its header, its tabs). Without a
   * target, or while it is not on screen (a narrow window folds it into a
   * menu), nothing is highlighted; a tour with `skipMissingTargets` leaves
   * such a step out instead.
   */
  target?: string;
  title: TranslationKey;
  body: TranslationKey;
  /** A control the bubble shows under the text. */
  picker?: "language";
}

/**
 * The screens a tour can run on, with the route that opens each. The list and
 * Home share one: which of them it shows is up to the active workspace.
 */
export const TOUR_SCREENS = {
  list: "/",
  home: "/",
  discover: "/discover",
  "auto-tag": "/auto-tag",
  tags: "/tags",
  history: "/history",
} as const;

export type TourScreen = keyof typeof TOUR_SCREENS;

/** "X.Y.Z" each, and both optional. */
export interface TourVersions {
  /** The first version that shows the tour. */
  from?: string;
  /**
   * The first version that no longer shows it. Only for a feature that is
   * being removed: when its screen changes, change the tour instead.
   */
  until?: string;
}

export interface Tour {
  /** Stable id stored in the seen list: never rename a shipped tour. */
  id: string;
  /** What the help list calls it. */
  name: TranslationKey;
  /** One short line under the name there: what the tour covers. */
  description: TranslationKey;
  /** The one screen it runs on. */
  screen: TourScreen;
  /**
   * The user guide's page on the feature, linked from the help list and the
   * last step: its file name in guide/ without ".md" ("auto-tag"), with a
   * heading if need be ("getting-started#apt"). A page elsewhere is a full
   * https:// URL.
   */
  guide?: string;
  /** Versions that show it; every version when left out. */
  versions?: TourVersions;
  /** Leave out a step whose target is not on screen (see TourStep.target). */
  skipMissingTargets?: boolean;
  steps: readonly TourStep[];
}

export const FIRST_LAUNCH_TOUR_ID = "first-launch";

export const FIRST_LAUNCH_TOUR: Tour = {
  id: FIRST_LAUNCH_TOUR_ID,
  name: "tour.firstLaunchName",
  description: "tour.firstLaunchDescription",
  screen: "list",
  guide: "getting-started",
  skipMissingTargets: true,
  steps: [
    // The language comes first, so the rest of the tour is in the one chosen.
    {
      title: "tour.languageTitle",
      body: "tour.languageBody",
      picker: "language",
    },
    { title: "tour.welcomeTitle", body: "tour.welcomeBody" },
    {
      target: "add-workspace",
      title: "tour.addWorkspaceTitle",
      body: "tour.addWorkspaceBody",
    },
    {
      target: "collections",
      title: "tour.collectionsTitle",
      body: "tour.collectionsBody",
    },
    { target: "search", title: "tour.searchTitle", body: "tour.searchBody" },
    // The search box is what opens the command menu with the mouse.
    {
      target: "search",
      title: "tour.commandTitle",
      body: "tour.commandBody",
    },
    { target: "view-mode", title: "tour.viewTitle", body: "tour.viewBody" },
    {
      target: "discover",
      title: "tour.discoverTitle",
      body: "tour.discoverBody",
    },
    { target: "pet", title: "tour.petTitle", body: "tour.petBody" },
    {
      target: "settings",
      title: "tour.settingsTitle",
      body: "tour.settingsBody",
    },
    { title: "tour.doneTitle", body: "tour.doneBody" },
  ],
};

const HOME_TOUR: Tour = {
  id: "home",
  name: "workspace.home",
  description: "tour.homeDescription",
  screen: "home",
  guide: "home",
  steps: [
    { title: "tour.homeIntroTitle", body: "tour.homeIntroBody" },
    {
      target: "home-module",
      title: "tour.homeModulesTitle",
      body: "tour.homeModulesBody",
    },
    {
      target: "home-refresh",
      title: "tour.homeRefreshTitle",
      body: "tour.homeRefreshBody",
    },
    {
      target: "home-edit",
      title: "tour.homeEditTitle",
      body: "tour.homeEditBody",
    },
    { title: "tour.homeArrangeTitle", body: "tour.homeArrangeBody" },
  ],
};

const VIEWS_TOUR: Tour = {
  id: "views",
  name: "tour.viewsName",
  description: "tour.viewsDescription",
  screen: "list",
  guide: "browsing",
  steps: [
    {
      target: "view-mode",
      title: "tour.viewsModesTitle",
      body: "tour.viewsModesBody",
    },
    {
      target: "view-timeline",
      title: "tour.viewsTimelineTitle",
      body: "tour.viewsTimelineBody",
    },
    {
      target: "view-filmstrip",
      title: "tour.viewsFilmstripTitle",
      body: "tour.viewsFilmstripBody",
    },
    {
      target: "view-graph",
      title: "tour.viewsGraphTitle",
      body: "tour.viewsGraphBody",
    },
    {
      target: "view-folder",
      title: "tour.viewsFolderTitle",
      body: "tour.viewsFolderBody",
    },
  ],
};

const DISCOVERY_TOUR: Tour = {
  id: "discovery",
  name: "discover.title",
  description: "tour.discoveryDescription",
  screen: "discover",
  guide: "discovery",
  steps: [
    {
      title: "tour.discoveryIntroTitle",
      body: "tour.discoveryIntroBody",
    },
    {
      target: "discover-order",
      title: "tour.discoveryOrderTitle",
      body: "tour.discoveryOrderBody",
    },
    {
      target: "discover-reshuffle",
      title: "tour.discoveryReshuffleTitle",
      body: "tour.discoveryReshuffleBody",
    },
  ],
};

const AUTO_TAG_TOUR: Tour = {
  id: "auto-tag",
  name: "autoTag.title",
  description: "tour.autoTagDescription",
  screen: "auto-tag",
  guide: "auto-tag",
  steps: [
    {
      title: "tour.autoTagIntroTitle",
      body: "tour.autoTagIntroBody",
    },
    {
      target: "auto-tag-regex",
      title: "tour.autoTagRegexTitle",
      body: "tour.autoTagRegexBody",
    },
    {
      target: "auto-tag-keywords",
      title: "tour.autoTagKeywordsTitle",
      body: "tour.autoTagKeywordsBody",
    },
    {
      target: "auto-tag-folders",
      title: "tour.autoTagFoldersTitle",
      body: "tour.autoTagFoldersBody",
    },
    {
      target: "auto-tag-suggest",
      title: "tour.autoTagSuggestTitle",
      body: "tour.autoTagSuggestBody",
    },
    { title: "tour.autoTagApplyTitle", body: "tour.autoTagApplyBody" },
  ],
};

const TAGS_TOUR: Tour = {
  id: "tags",
  name: "tags.title",
  description: "tour.tagsDescription",
  screen: "tags",
  guide: "tags",
  steps: [
    {
      title: "tour.tagsIntroTitle",
      body: "tour.tagsIntroBody",
    },
    {
      target: "tags-view",
      title: "tour.tagsViewTitle",
      body: "tour.tagsViewBody",
    },
    {
      target: "tags-search",
      title: "tour.tagsSearchTitle",
      body: "tour.tagsSearchBody",
    },
    {
      title: "tour.tagsManageTitle",
      body: "tour.tagsManageBody",
    },
  ],
};

const HISTORY_TOUR: Tour = {
  id: "history",
  name: "history.title",
  description: "tour.historyDescription",
  screen: "history",
  guide: "bookmarks",
  steps: [
    {
      title: "tour.historyIntroTitle",
      body: "tour.historyIntroBody",
    },
    {
      target: "history-via",
      title: "tour.historyViaTitle",
      body: "tour.historyViaBody",
    },
    {
      title: "tour.historyListTitle",
      body: "tour.historyListBody",
    },
  ],
};

const PLAYLIST_TOUR: Tour = {
  id: "playlist",
  name: "settings.tabPlayback",
  description: "tour.playlistDescription",
  screen: "list",
  guide: "playlist",
  steps: [
    {
      title: "tour.playlistIntroTitle",
      body: "tour.playlistIntroBody",
    },
    {
      target: "playlist-play",
      title: "tour.playlistPlayTitle",
      body: "tour.playlistPlayBody",
    },
    {
      title: "tour.playlistPlayerTitle",
      body: "tour.playlistPlayerBody",
    },
  ],
};

/** The tours the help list offers, in its order. */
export const HELP_TOURS: readonly Tour[] = [
  FIRST_LAUNCH_TOUR,
  HOME_TOUR,
  VIEWS_TOUR,
  DISCOVERY_TOUR,
  AUTO_TAG_TOUR,
  TAGS_TOUR,
  HISTORY_TOUR,
  PLAYLIST_TOUR,
];

/** Tours that start on their own once, after an update, oldest first. */
export const FEATURE_TOURS: readonly Tour[] = [];

const ALL_TOURS: readonly Tour[] = [...HELP_TOURS, ...FEATURE_TOURS];

export function findTour(id: string): Tour | undefined {
  return ALL_TOURS.find((tour) => tour.id === id);
}

export function tourSelector(target: string): string {
  return `[data-tour="${target}"]`;
}

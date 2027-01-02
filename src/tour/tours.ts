// Guided tours, defined as data. A step points at the element carrying
// `data-tour="<target>"` and names the i18n keys for what the pet says there.
//
// Adding a feature tour: append it to FEATURE_TOURS, put the `data-tour`
// attributes on its targets, and add the strings to every locale. It then runs
// once for everyone who has already been through (or skipped) the first-launch
// tour; a new user is marked as having seen it when the first-launch tour ends.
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

/** The screens a tour can run on, with the route that opens each. */
export const TOUR_SCREENS = {
  home: "/",
  discover: "/discover",
  "auto-tag": "/auto-tag",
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
  /** The one screen it runs on. */
  screen: TourScreen;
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
  screen: "home",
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
    { target: "view-mode", title: "tour.viewTitle", body: "tour.viewBody" },
    {
      target: "discover",
      title: "tour.discoverTitle",
      body: "tour.discoverBody",
    },
    { target: "pet", title: "tour.petTitle", body: "tour.petBody" },
    {
      target: "command-menu",
      title: "tour.commandTitle",
      body: "tour.commandBody",
    },
    {
      target: "settings",
      title: "tour.settingsTitle",
      body: "tour.settingsBody",
    },
    { title: "tour.doneTitle", body: "tour.doneBody" },
  ],
};

const DISCOVERY_TOUR: Tour = {
  id: "discovery",
  name: "discover.title",
  screen: "discover",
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

/** The tours the help list offers, in its order. */
export const HELP_TOURS: readonly Tour[] = [FIRST_LAUNCH_TOUR, DISCOVERY_TOUR];

/** Tours that start on their own once, after an update, oldest first. */
export const FEATURE_TOURS: readonly Tour[] = [];

const ALL_TOURS: readonly Tour[] = [...HELP_TOURS, ...FEATURE_TOURS];

export function findTour(id: string): Tour | undefined {
  return ALL_TOURS.find((tour) => tour.id === id);
}

export function tourSelector(target: string): string {
  return `[data-tour="${target}"]`;
}

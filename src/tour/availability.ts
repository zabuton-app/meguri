// Which tours the running version shows.
import { compareVersions } from "@shared/version";
import { appVersion } from "@/lib/appVersion";
import { HELP_TOURS, type Tour } from "./tours";

/**
 * Whether the running version is in the tour's range (see TourVersions). A
 * version that is not known hides nothing. In development `from` is ignored:
 * the version there is still that of the last release, so a tour for the next
 * one could not be tried out.
 */
export function isTourAvailable(
  tour: Pick<Tour, "versions">,
  version: string = appVersion(),
  dev: boolean = import.meta.env.DEV,
): boolean {
  const { from, until } = tour.versions ?? {};
  if (!version) return true;
  if (from && !dev && compareVersions(version, from) < 0) return false;
  return !until || compareVersions(version, until) < 0;
}

/** The tours the help list offers, in its order. */
export function helpTours(): readonly Tour[] {
  return HELP_TOURS.filter((tour) => isTourAvailable(tour));
}

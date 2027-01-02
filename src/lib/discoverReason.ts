// Why Discovery's draw picked a file, in words: on its cards and on Home's.
import type { DiscoverReason } from "@/ipc/types";
import type { TFunc } from "@/i18n/I18nProvider";

export function discoverReasonLabel(t: TFunc, reason: DiscoverReason): string {
  switch (reason.kind) {
    case "neverOpened":
      return t("discover.reason.neverOpened");
    case "notOpened":
      return t("discover.reason.notOpened", { count: reason.months ?? 1 });
    case "staleFavorite":
      return t("discover.reason.staleFavorite");
    case "favorite":
      return t("discover.reason.favorite");
    case "opened": {
      const days = reason.days ?? 0;
      if (days === 0) return t("discover.reason.openedToday");
      if (days === 1) return t("discover.reason.openedYesterday");
      return t("discover.reason.openedDaysAgo", { count: days });
    }
  }
}

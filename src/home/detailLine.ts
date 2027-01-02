// The line under a file's name on Home: what its module's query says of it.
import type { FileRow } from "@/ipc/types";
import type { Lang, TFunc } from "@/i18n/I18nProvider";
import { formatDate } from "@/lib/dates";
import { discoverReasonLabel } from "@/lib/discoverReason";
import type { HomeQueryId } from "./modules";

export function detailLine(
  query: HomeQueryId,
  file: FileRow,
  t: TFunc,
  lang: Lang,
): string {
  switch (query) {
    case "suggestions":
      return file.discoverReason
        ? discoverReasonLabel(t, file.discoverReason)
        : "";
    case "continue": {
      if (!file.duration) return "";
      const seconds = file.duration - (file.resumePosition ?? 0);
      return t("home.minutesLeft", {
        count: Math.max(1, Math.round(seconds / 60)),
      });
    }
    case "opened":
    case "music":
      return file.lastAccessedAt == null
        ? ""
        : formatDate(new Date(file.lastAccessedAt * 1000), lang);
    case "added":
      return formatDate(new Date(file.addedAt * 1000), lang);
    // Favorites and the smart collections.
    default:
      return "★".repeat(file.rating);
  }
}

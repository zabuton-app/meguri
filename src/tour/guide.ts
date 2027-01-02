// The page of the user guide a tour links to (Tour.guide).
import { toast } from "sonner";
import { useI18n, type Lang } from "@/i18n/I18nProvider";
import { api } from "@/ipc/client";

/** Where the guide (guide/) is published. Change it here if it moves. */
const GUIDE_URL = "https://zabuton-app.github.io/meguri/guide/";

/** A page is in the app's language; a full URL is used as it is. */
export function guideUrl(guide: string, lang: Lang): string {
  if (guide.startsWith("https://")) return guide;
  return `${GUIDE_URL}${lang === "en" ? "" : `${lang}/`}${guide}`;
}

/** Opens a tour's guide page in the browser. */
export function useOpenGuide(): (guide: string) => void {
  const { t, lang } = useI18n();
  return (guide) => {
    void api
      .openUrl(guideUrl(guide, lang))
      .catch(() => toast.error(t("help.guideFailed")));
  };
}

// What a module can be made to show: the built-in queries, then the smart
// collections.
import { useQuery } from "@tanstack/react-query";
import { smartCollectionsQuery } from "@/hooks/useSmartCollections";
import { useI18n } from "@/i18n/I18nProvider";
import { savedFilter } from "@/lib/smartCollections";
import { HOME_QUERY_IDS, SAVED_QUERY_PREFIX } from "@shared/ipc/schema";
import { QUERY_TITLES, type HomeQueryId } from "./modules";

export function useQueryChoices(): { query: HomeQueryId; title: string }[] {
  const { t } = useI18n();
  const { data } = useQuery(smartCollectionsQuery);
  return [
    ...HOME_QUERY_IDS.map((query) => ({
      query,
      title: t(QUERY_TITLES[query]),
    })),
    ...(data?.collections ?? [])
      .filter((c) => savedFilter(c) !== null)
      .map((c) => ({
        query: `${SAVED_QUERY_PREFIX}${c.id}` as HomeQueryId,
        title: c.name,
      })),
  ];
}

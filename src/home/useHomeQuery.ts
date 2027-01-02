// What a module's query is called and searches for.
import { useQuery } from "@tanstack/react-query";
import { smartCollectionsQuery } from "@/hooks/useSmartCollections";
import { useI18n } from "@/i18n/I18nProvider";
import type { SearchQuery } from "@/ipc/types";
import { savedFilter } from "@/lib/smartCollections";
import { SAVED_QUERY_PREFIX } from "@shared/ipc/schema";
import {
  QUERY_FILTERS,
  QUERY_TITLES,
  type BuiltInQuery,
  type HomeQueryId,
} from "./modules";

export interface HomeQuery {
  title: string;
  /** Null for the suggestions, which are drawn, and for a missing one. */
  filter: SearchQuery | null;
  /** A smart collection that was deleted since. */
  missing: boolean;
}

export function useHomeQuery(query: HomeQueryId): HomeQuery {
  const { t } = useI18n();
  const { data } = useQuery(smartCollectionsQuery);
  if (!query.startsWith(SAVED_QUERY_PREFIX)) {
    const builtIn = query as BuiltInQuery;
    return {
      title: t(QUERY_TITLES[builtIn]),
      filter: QUERY_FILTERS[builtIn],
      missing: false,
    };
  }
  const id = query.slice(SAVED_QUERY_PREFIX.length);
  const saved = data?.collections.find((c) => c.id === id);
  const filter = saved ? savedFilter(saved) : null;
  return {
    title: saved && filter ? saved.name : t("home.query.deleted"),
    filter,
    missing: data !== undefined && filter === null,
  };
}

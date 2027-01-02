// What a module's query is called and searches for.
import { useQuery } from "@tanstack/react-query";
import { smartCollectionsQuery } from "@/hooks/useSmartCollections";
import { useI18n, type TFunc } from "@/i18n/I18nProvider";
import type { SearchQuery } from "@/ipc/types";
import { savedFilter, type SmartCollection } from "@/lib/smartCollections";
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
  return homeQueryOf(query, data?.collections, t);
}

/** `collections` is undefined until they are read. */
export function homeQueryOf(
  query: HomeQueryId,
  collections:
    readonly Pick<SmartCollection, "id" | "name" | "query">[] | undefined,
  t: TFunc,
): HomeQuery {
  if (!query.startsWith(SAVED_QUERY_PREFIX)) {
    const builtIn = query as BuiltInQuery;
    return {
      title: t(QUERY_TITLES[builtIn]),
      filter: QUERY_FILTERS[builtIn],
      missing: false,
    };
  }
  const id = query.slice(SAVED_QUERY_PREFIX.length);
  const saved = collections?.find((c) => c.id === id);
  const filter = saved ? savedFilter(saved) : null;
  return {
    title: saved && filter ? saved.name : t("home.query.deleted"),
    filter,
    missing: collections !== undefined && filter === null,
  };
}

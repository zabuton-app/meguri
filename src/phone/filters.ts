import type { SearchQuery } from "@/ipc/types";

export interface LibraryFilters {
  kind: string | null;
  favorite: boolean;
  /** 0 means no minimum. */
  ratingMin: number;
}

export const NO_FILTERS: LibraryFilters = {
  kind: null,
  favorite: false,
  ratingMin: 0,
};

export function toSearchQuery(q: string, f: LibraryFilters): SearchQuery {
  const query: SearchQuery = {};
  if (q) query.q = q;
  if (f.kind) query.kinds = [f.kind];
  if (f.favorite) query.favorite = true;
  if (f.ratingMin > 0) query.ratingMin = f.ratingMin;
  return query;
}

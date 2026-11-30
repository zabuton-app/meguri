import { useCallback, useEffect, useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { useFilesSearch } from "@/hooks/useFilesSearch";
import { ChevronDown, Search } from "lucide-react";
import { FilterBar, ViewToggle } from "./FilterBar";
import { NO_FILTERS, toSearchQuery, type LibraryFilters } from "./filters";
import { Panel, PhoneFrame } from "./Frame";
import { ResultGrid } from "./ResultGrid";
import { ResultList } from "./ResultList";
import { RESULTS_PANEL } from "./useResultsVirtualizer";
import { useViewMode } from "./viewMode";
import { Loading, LoadFailed } from "./WorkspacePicker";

interface Props {
  workspaceId: string;
  label: string;
  onOpen: (fileId: number) => void;
  /** Given only when more than one workspace is shared. */
  onSwitchWorkspace?: () => void;
}

const SEARCH_DEBOUNCE_MS = 250;

export function LibraryPage({
  workspaceId,
  label,
  onOpen,
  onSwitchWorkspace,
}: Props) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  // Not per keystroke (nor per IME intermediate string): each change is a
  // round trip and a query on the host.
  useEffect(() => {
    const timer = setTimeout(() => setQ(text), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  const [filters, setFilters] = useState<LibraryFilters>(NO_FILTERS);
  const [view, setView] = useViewMode();
  const Results = view === "grid" ? ResultGrid : ResultList;
  const filter = toSearchQuery(q, filters);
  const search = useFilesSearch(
    workspaceId,
    filter,
    true,
    undefined,
    true,
    // The phone never pages backwards, so the cache keeps every page.
    null,
  );
  const files = search.data?.pages.flatMap((p) => p.items) ?? [];

  // Not while the previous text's rows stand in for the new one's: their
  // pages belong to the other query (see useFilesSearch).
  const canPage =
    search.hasNextPage &&
    !search.isFetchingNextPage &&
    !search.isPlaceholderData;
  const fetchNext = search.fetchNextPage;
  const onEndReached = useCallback(() => {
    if (canPage) void fetchNext();
  }, [canPage, fetchNext]);

  const open = (id: number) => {
    history.pushState({ f: id }, "", `?f=${id}`);
    onOpen(id);
  };

  return (
    <PhoneFrame>
      <Panel className="flex shrink-0 flex-col gap-3 p-3" as="div">
        <header className="flex items-center justify-between gap-2">
          {onSwitchWorkspace ? (
            <button
              type="button"
              onClick={onSwitchWorkspace}
              aria-label={t("phone.switchWorkspace")}
              className="flex min-h-11 min-w-0 items-center gap-1 text-left text-lg font-semibold"
            >
              <span className="truncate">{label}</span>
              <ChevronDown
                className="h-4 w-4 shrink-0 text-muted"
                aria-hidden
              />
            </button>
          ) : (
            <h1 className="truncate text-lg font-semibold">{label}</h1>
          )}
          <ViewToggle value={view} onChange={setView} />
        </header>
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("phone.searchPlaceholder")}
            aria-label={t("phone.search")}
            className="min-h-11 w-full rounded-xl bg-surface pr-3 pl-9"
          />
        </div>
        <FilterBar value={filters} onChange={setFilters} />
      </Panel>

      {search.isError || search.isPending ? (
        <Panel as="main" className={RESULTS_PANEL}>
          {search.isError ? (
            <LoadFailed onRetry={() => void search.refetch()} />
          ) : (
            <Loading />
          )}
        </Panel>
      ) : (
        <Results
          files={files}
          workspaceId={workspaceId}
          onOpen={open}
          onEndReached={onEndReached}
          resetKey={JSON.stringify(filter)}
        />
      )}
    </PhoneFrame>
  );
}

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { SharedPeer } from "@shared/ipc/schema";
import { resolveSortDir } from "@shared/sortDir";
import type { SearchQuery } from "@/ipc/types";
import { useI18n } from "@/i18n/I18nProvider";
import { useFilesSearch } from "@/hooks/useFilesSearch";
import { useWatchLater } from "@/hooks/useWatchLater";
import { statusText } from "@/lib/remote";
import { ChevronDown, Search } from "lucide-react";
import { DiscoverButton } from "./discover/DiscoverButton";
import { FilterBar, ViewToggle } from "./FilterBar";
import { DisplayMenu } from "./DisplayMenu";
import { SortMenu } from "./SortMenu";
import { StatusBar } from "./StatusBar";
import { NO_FILTERS, toSearchQuery, type LibraryFilters } from "./filters";
import { cn } from "@/lib/utils";
import { Panel } from "./Frame";
import type { ResultsHandle } from "./neighbors";
import { ResultGrid } from "./ResultGrid";
import { ResultsSkeleton } from "./ResultsSkeleton";
import { ResultList, type OpenFile } from "./ResultList";
import { ResultTable } from "./ResultTable";
import { RESULTS_PANEL } from "./useResultsVirtualizer";
import { usePhoneSort, type Sort } from "./sort";
import { useFileMenu } from "./useFileMenu";
import { useViewMode } from "./viewMode";
import { useWide } from "./useWide";
import { LoadFailed } from "./WorkspacePicker";

interface Props {
  workspaceId: string;
  label: string;
  /** The other PC the workspace is on; absent for the host's own. */
  peer?: SharedPeer;
  /** What a See all on Home opens it with: conditions and an order, until the
   *  chip that names them is removed. */
  preset?: {
    title: string;
    query: SearchQuery;
    /** Its files start where they were left. */
    resume: boolean;
  };
  onOpen: (file: OpenFile) => void;
  /** Opens Discovery on the files the conditions leave. */
  onDiscover?: (filter: SearchQuery) => void;
  /** Given only when more than one workspace is shared. */
  onSwitchWorkspace?: () => void;
  /** Receives the loaded rows, for stepping from one open file to the next. */
  resultsRef?: MutableRefObject<ResultsHandle | null>;
  /** The audio bar, above the status bar as on the desktop. */
  nowPlaying?: ReactNode;
}

const SEARCH_DEBOUNCE_MS = 250;

/**
 * What a See all opens with. Without an order of its own, the one its module
 * had: the host's. A direction left out is the one the host gives that order,
 * for the sort button to show.
 */
function sortOf({ sort = "added", sortDir }: SearchQuery): Sort {
  return { sort, dir: resolveSortDir(sort, sortDir) };
}

export function LibraryPage({
  workspaceId,
  label,
  peer,
  preset: opened,
  onOpen,
  onDiscover,
  onSwitchWorkspace,
  resultsRef,
  nowPlaying,
}: Props) {
  const { t } = useI18n();
  const wide = useWide();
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
  const watchLater = useWatchLater();
  const [openMenu, fileMenu] = useFileMenu(watchLater);
  // A collection starts in its own order; the other libraries start in the
  // added order, and keep whatever was picked on this phone.
  const [ownSort, setOwnSort] = usePhoneSort(workspaceId);
  const [preset, setPreset] = useState(opened);
  // Its own, so that an order picked under the chip is not kept as the library's.
  const [presetSort, setPresetSort] = useState<Sort | null>(
    opened ? sortOf(opened.query) : null,
  );
  const sort = (preset && presetSort) || ownSort;
  const setSort = preset ? setPresetSort : setOwnSort;
  const filter = { ...preset?.query, ...toSearchQuery(q, filters) };
  filter.sort = sort.sort;
  if (sort.dir) filter.sortDir = sort.dir;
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
  // As the desktop's status bar: the files shown only once something narrows
  // the library, and the total otherwise.
  const narrowed = !!(
    preset ||
    q ||
    filters.kind ||
    filters.favorite ||
    filters.ratingMin
  );
  const statusBar = (
    <StatusBar
      workspaceId={workspaceId}
      shown={narrowed && search.data ? files.length : null}
      more={narrowed && search.hasNextPage}
    />
  );

  // Not while the previous text's rows stand in for the new one's: their
  // pages belong to the other query (see useFilesSearch).
  // A failed next page waits for its retry button rather than being asked
  // for again on every scroll near the end.
  const nextFailed = search.isFetchNextPageError;
  const canPage =
    search.hasNextPage &&
    !search.isFetchingNextPage &&
    !search.isPlaceholderData &&
    !nextFailed;
  const fetchNext = search.fetchNextPage;

  // The host relays another PC's calls, so a failure is usually that PC: ask
  // the host again so the status shown is current, and name the PC only if
  // the host answered. Otherwise it is the host (remote access off, out of
  // reach) and the generic text says so. Keyed by the failure, so a retry
  // that fails again asks again.
  const errorAt = search.isError ? search.errorUpdatedAt : 0;
  const remote = peer !== undefined;
  const queryClient = useQueryClient();
  const [hostAnsweredAt, setHostAnsweredAt] = useState(0);
  useEffect(() => {
    if (!errorAt || !remote) return;
    let live = true;
    void queryClient
      .refetchQueries({ queryKey: ["workspaces_list"] })
      .then(() => {
        const list = queryClient.getQueryState(["workspaces_list"]);
        if (live && list?.status === "success") setHostAnsweredAt(errorAt);
      });
    return () => {
      live = false;
    };
  }, [errorAt, remote, queryClient]);
  const failedText =
    peer && errorAt && hostAnsweredAt === errorAt
      ? // The status is only worth naming once the host knows the PC is down;
        // until then it still reads online.
        peer.status === "online" || peer.status === "checking"
        ? t("phone.peerLoadFailedNoStatus", { name: peer.name })
        : t("phone.peerLoadFailed", {
            name: peer.name,
            status: statusText(t, peer.status),
          })
      : undefined;
  const onEndReached = useCallback(() => {
    if (canPage) void fetchNext();
  }, [canPage, fetchNext]);

  // After every commit, so a swipe never sees the previous render's rows. A
  // layout effect, because the lint rules forbid writing a ref during render.
  useLayoutEffect(() => {
    if (!resultsRef) return;
    resultsRef.current = {
      files,
      hasMore: search.hasNextPage,
      resume: preset?.resume,
      loadMore: async () => {
        // Not while the previous text's rows stand in: their pages belong to the
        // other query. Joins a fetch the list already started instead of
        // asking the host again.
        if (search.isPlaceholderData || !search.hasNextPage) return files;
        const result = await fetchNext({ cancelRefetch: false });
        return result.data?.pages.flatMap((p) => p.items) ?? files;
      },
    };
  });
  // Also a layout effect: a passive one would run after the next library's
  // layout effect above (a workspace switch remounts it) and clear its rows.
  useLayoutEffect(
    () => () => {
      if (resultsRef) resultsRef.current = null;
    },
    [resultsRef],
  );

  const open = (file: OpenFile) => {
    history.pushState(
      { f: file.id },
      "",
      `?w=${encodeURIComponent(file.workspaceId)}&f=${file.id}`,
    );
    onOpen(file);
  };

  const filterBar = (
    <FilterBar
      value={filters}
      onChange={setFilters}
      preset={
        preset && {
          title: preset.title,
          onRemove: () => setPreset(undefined),
        }
      }
    />
  );

  const discoverButton = onDiscover && (
    <DiscoverButton
      onClick={() => onDiscover(filter)}
      disabled={files.length === 0}
    />
  );

  const searchField = (className: string) => (
    // The box with the icon in it is the part, not the input: a filter a theme
    // puts on the input would draw it over the icon.
    <div
      data-slot="search-trigger"
      className={cn("relative rounded-xl bg-surface", className)}
    >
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
        className="min-h-11 w-full rounded-xl bg-transparent pr-3 pl-9"
      />
    </div>
  );
  const resultsProps = {
    files,
    onOpen: open,
    // Another PC's files can only be viewed.
    onMenu: peer ? undefined : openMenu,
    watchLater,
    onEndReached,
    resetKey: JSON.stringify(filter),
  };
  // Only the first page failing replaces the list; a later page's failure
  // keeps what was loaded (nextFailedBar below).
  const status = search.isError && !nextFailed && (
    <LoadFailed onRetry={() => void search.refetch()} message={failedText} />
  );
  // The shape of the results, not a line of text, while the first page loads.
  const pending = !status && search.isPending;

  const nextFailedBar = nextFailed && (
    <div
      role="alert"
      className="flex shrink-0 items-center justify-between gap-3 rounded-xl bg-surface px-3 py-2 text-sm"
    >
      <span>{failedText ?? t("phone.loadFailed")}</span>
      <button
        type="button"
        onClick={() => void fetchNext()}
        className="min-h-11 rounded-[10px] px-3 font-semibold text-primary"
      >
        {t("phone.retry")}
      </button>
    </div>
  );

  // The caller's PhoneFrame holds this, and on a tablet the rail beside it.
  if (wide)
    return (
      <Panel
        as="main"
        slot="content-panel"
        className="flex min-w-0 flex-1 flex-col"
      >
        <div className="flex shrink-0 flex-col gap-3 border-b border-border p-3">
          <header className="flex items-center gap-3">
            <h1 className="truncate text-lg font-semibold">{label}</h1>
            {searchField("ml-auto w-full max-w-[520px]")}
            {/* relative: the menus' panels hang from the group's right edge. */}
            <div className="relative flex shrink-0 items-center gap-3">
              <SortMenu
                workspaceId={workspaceId}
                value={sort}
                onChange={setSort}
              />
              <DisplayMenu />
              <ViewToggle value={view} onChange={setView} />
            </div>
          </header>
          {filterBar}
        </div>
        {status ? (
          <div className={`${RESULTS_PANEL} p-3`}>{status}</div>
        ) : pending ? (
          <ResultsSkeleton view={view} wide />
        ) : view === "grid" ? (
          <ResultGrid {...resultsProps} columns="auto" />
        ) : (
          <ResultTable {...resultsProps} />
        )}
        {discoverButton}
        {nextFailedBar && <div className="p-3 pt-0">{nextFailedBar}</div>}
        {nowPlaying}
        {statusBar}
        {fileMenu}
      </Panel>
    );

  const Results = view === "grid" ? ResultGrid : ResultList;
  return (
    <>
      {/* text-fg here and on the other parts: a theme that redefines the colors
          on a part recolors the text only where its color is set. */}
      <Panel
        as="div"
        slot="title-bar"
        className="flex shrink-0 flex-col gap-3 p-3 text-fg"
      >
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
          {/* relative: the menus' panels hang from the group's right edge, so
              they stay on a narrow screen. */}
          <div className="relative flex shrink-0 items-center gap-2">
            <SortMenu
              workspaceId={workspaceId}
              value={sort}
              onChange={setSort}
            />
            <DisplayMenu />
            <ViewToggle value={view} onChange={setView} />
          </div>
        </header>
        {searchField("")}
        {filterBar}
      </Panel>

      {/* The status bar is inside the panel, as on the tablet and the desktop:
          themes style it as the panel's last strip, rounded by its corners. */}
      <Panel
        as="main"
        slot="content-panel"
        className="flex min-h-0 flex-1 flex-col"
      >
        {status ? (
          <div className={RESULTS_PANEL}>{status}</div>
        ) : pending ? (
          <ResultsSkeleton view={view} wide={false} />
        ) : (
          <Results {...resultsProps} />
        )}
        {discoverButton}
        {statusBar}
      </Panel>
      {nextFailedBar}
      {nowPlaying}
      {fileMenu}
    </>
  );
}

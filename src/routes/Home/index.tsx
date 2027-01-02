// List screen. Header (root/scan/theme) + filters + condition badges + progress +
// infinite-scroll grid. On thumb:done, reload the corresponding thumbnail.
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Link,
  Outlet,
  matchPath,
  useLocation,
  useNavigate,
} from "react-router";
import {
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import { toast } from "sonner";
import { FolderPlus, PlayCircle, Sparkles } from "lucide-react";
import { api, events, type ThumbDone } from "@/ipc/client";
import {
  ALL_ID,
  COLLECTION_ID_PREFIX,
  HOME_ID,
  WATCH_LATER_ID,
  spansEveryWorkspace,
} from "@shared/workspaceIds";
import type {
  AppStatus,
  FileRow,
  SearchQuery,
  SearchResult,
  UserCollection,
  WorkspaceInfo,
} from "@/ipc/types";
import { Button } from "@/components/ui/button";
import { MANUAL_SORT } from "@shared/sortDir";
import { MediaGrid } from "@/components/MediaGrid";
import { HeatmapView } from "@/heatmap/HeatmapView";
import { MediaList } from "@/components/MediaList";
import {
  MediaNavProvider,
  type MediaNav,
  PlaylistNavProvider,
} from "@/components/MediaNavContext";
import { CollectionEditDialog } from "@/components/CollectionEditDialog";
import { WorkspaceEditDialog } from "@/components/WorkspaceEditDialog";
import { HelpDialog } from "@/components/HelpDialog";
import { ShortcutsOverlay } from "@/components/ShortcutsOverlay";
import { usePreferences } from "@/settings/PreferencesProvider";
import { NAV_BINDINGS, isHelpKey, matchAny } from "@/settings/keybindings";
import { cn } from "@/lib/utils";
import { FilterBar } from "@/components/FilterBar";
import { SearchTrigger } from "@/components/SearchTrigger";
import { RemoteStateGate } from "@/components/RemoteStateScreen";
import { ScanProgress } from "@/components/ScanProgress";
import { CommandMenu } from "@/components/CommandMenu";
import { Pet } from "@/components/pet/Pet";
import { dropPass } from "@/routes/Player/detour";
import { useConfirm } from "@/components/ConfirmDialog";
import {
  highlightSearchToken,
  onApplyTagFilter,
  onOpenCommandMenu,
  onOpenHelp,
  onOpenShortcuts,
  onSearchLibrary,
  onShowMatchingFiles,
} from "@/lib/ui-events";
import { useI18n } from "@/i18n/I18nProvider";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { EXT_CATALOG_QUERY_KEY } from "@/hooks/useExtCatalog";
import { recordRecentSearch } from "@/hooks/useRecentSearches";
import { useAppStatus } from "@/hooks/useAppStatus";
import { useActiveRemote } from "@/hooks/useActiveRemote";
import {
  isRemoteId,
  remoteCollectionId,
  remoteWorkspaceName,
} from "@/lib/remote";
import { setScanning, useScanning } from "@/hooks/useScanning";
import { useFilesSearch } from "@/hooks/useFilesSearch";
import { useFolderPathActions } from "@/hooks/useFolderPathActions";
import { filesSearchListOffset } from "@/lib/filesSearch";
import { useStartupTimings } from "@/hooks/useStartupTimings";
import { patchCollectionItemOrder } from "@/lib/queryCache";
import { TimelineView } from "@/timeline/TimelineView";
import { FilmstripView } from "@/filmstrip/FilmstripView";
import { useTimelineView } from "./useTimelineView";
import { usePeekDocked } from "@/routes/MediaDetail/peekDocked";
import { fileWorkspaceId } from "@/routes/MediaDetail/fileWorkspace";
import { useImmersiveViewOpen } from "@/components/immersiveView";
import { PEEK_INSET_DOCK_PROPS } from "@/routes/MediaDetail/usePeekResize";
import { SelectionProvider } from "@/components/SelectionContext";
import { walksPlaybackOrder } from "@/lib/playbackOrder";
import { readInBulkBatches } from "@/lib/bulkEdit";
import { FolderHeader } from "@/components/FolderHeader";
import { defaultQueryOf, hasFilterConditions } from "@/lib/smartCollections";
import {
  initialFilter,
  smartCollectionsQuery,
} from "@/hooks/useSmartCollections";
import { useFolderNav } from "./useFolderNav";
import { useFolderFilter } from "./useFolderFilter";
import { useSettledFilter } from "./useSettledFilter";
import { bumpThumbVersions } from "@/lib/thumbVersionStore";
import { mediaSortId } from "@/lib/mediaSortId";
import { useHeatmapFilter } from "./useHeatmapFilter";
import { setListCounts, type ListCounts } from "@/hooks/useListCounts";
import { useFolderNavKeys } from "./useFolderNavKeys";
import { useFolderPlaylist } from "./useFolderPlaylist";
import { useTour } from "@/tour/TourProvider";
import { HomeHeader } from "./HomeHeader";
import { useScanNotices, type ManualScanMode } from "./useScanNotices";
import { SelectionLayer } from "./SelectionLayer";
import {
  VIEW_KEY,
  type ViewMode,
  addSearchTokens,
  replaceSearchTokens,
  discoverPath,
  BY_FOLDER_KEY,
  LIST_MAIN_ID,
  hasFolderForm,
  isFolderView,
  parseViewMode,
} from "./utils";
import { scrollListByPage, turnListPage } from "./pageScroll";
import { appName } from "@/lib/appName";
import { invalidateWorkspaceScoped } from "@/lib/workspaceScope";
import { recallRecentSearch } from "@/lib/recentSearches";
import {
  HOME_QUERY_LIMIT,
  SUGGESTIONS_KEY,
  UNREADABLE_KEY,
} from "@/home/modules";
import { clearHomeOrder, openFromHome } from "@/routes/Discover/utils";
import { useHomeNav } from "@/home/useHomeNav";
import { useSuggestions } from "@/home/useModuleFiles";
import { isTyping } from "@/lib/keyTarget";

// The graph view carries WebGL and graph libraries the list views never need,
// so it is loaded the first time it is shown.
const GraphView = lazy(() =>
  import("@/graph/GraphView").then((m) => ({ default: m.GraphView })),
);

const HomeView = lazy(() => import("@/home/HomeView"));

// What Home is narrowed by: nothing. The list's conditions are kept for the
// next list, and not shown meanwhile.
const NO_CONDITIONS: SearchQuery = {};

// A second Esc within this window (ms) confirms closing to tray.
const ESC_CLOSE_CONFIRM_MS = 2000;
// Fewest ms between folder listing refreshes while thumbnails are generated.
const FOLDER_REFRESH_MS = 2000;
// A search is remembered for the command menu once it has stayed put this
// long (ms), not at every keystroke on the way to it.
const RECENT_SEARCH_SETTLE_MS = 1500;

export default function Home() {
  const { t } = useI18n();
  const folderPathActions = useFolderPathActions();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const location = useLocation();
  const navigate = useNavigate();
  const { keybindingPreset } = usePreferences();
  // Shared with the StatusBar, which App mounts outside the router.
  const scanning = useScanning();
  /** The shortcuts overlay ("?"). */
  const [helpOpen, setHelpOpen] = useState(false);
  /** The help list (the rail's "?" button). */
  const [helpListOpen, setHelpListOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  // Opens on the default saved search, if one is set (see initialFilter).
  const [filter, setFilter] = useState<SearchQuery>(() => initialFilter(qc));
  // Compared by identity below: every later filter is a new object.
  const [openedWith, setOpenedWith] = useState(filter);
  // The saved searches normally load before the first render (renderApp).
  // When that failed, the default is applied once they arrive, unless the
  // filter was changed in the meantime.
  const smartCollections = useQuery(smartCollectionsQuery).data;
  const [awaitingDefault, setAwaitingDefault] = useState(
    () => qc.getQueryData(smartCollectionsQuery.queryKey) === undefined,
  );
  if (awaitingDefault && smartCollections) {
    setAwaitingDefault(false);
    const query = defaultQueryOf(
      smartCollections.collections,
      smartCollections.defaultId,
    );
    if (query && filter === openedWith) {
      setFilter(query);
      setOpenedWith(query);
    }
  }
  // What the list queries run on: `filter` with its free text held back while
  // it is being typed (see useSettledFilter). The filter bar shows `filter`.
  const status = useAppStatus();
  // Home is the active workspace: its modules are shown in place of the list,
  // which waits, its conditions and its view included.
  const homeActive = status.data?.workspaceId === HOME_ID;
  // Arranging its modules. Leaving Home ends it, and so does a tour: what it
  // points at is not there meanwhile.
  const { reportScreen, step: tourStep } = useTour();
  const [editingHome, setEditingHome] = useState(false);
  if (editingHome && (!homeActive || tourStep)) setEditingHome(false);
  const queryFilter = useSettledFilter(
    filter,
    status.data?.workspaceId ?? null,
  );
  const manualScanJobs = useRef(new Map<string, ManualScanMode>());
  const { notifyScanDone, notifyRootUnreadable } = useScanNotices();
  const [listView, setViewMode] = useLocalStorage<ViewMode>(
    VIEW_KEY,
    "grid",
    parseViewMode,
  );
  // No view of the list has anything to load or draw on Home.
  const view = homeActive ? "grid" : listView;
  const [byFolder, setByFolder] = useLocalStorage<boolean>(
    BY_FOLDER_KEY,
    false,
    (raw) => raw === "true",
  );
  const remote = useActiveRemote();
  // A paired PC's workspace names itself in the search box and the menu.
  const searchPlaceholder = remote
    ? t("filter.searchRemotePlaceholder", {
        workspace: remoteWorkspaceName(remote, status.data?.workspaceId, t),
        host: remote.host,
      })
    : undefined;
  const workspaces = useQuery({
    queryKey: ["workspaces_list"],
    queryFn: api.workspacesList,
  });
  const activeCollection =
    workspaces.data?.collections.find((c) => c.active) ?? null;
  // The collection the list shows, a paired PC's included: its manual order
  // and Watch Later's presentation apply wherever it lives. Editing it (the
  // header's pencil, drag to reorder) stays with activeCollection: local only.
  const collectionScopeId =
    activeCollection?.id ?? remoteCollectionId(status.data?.workspaceId);
  // The active real workspace (excludes Home and "All", which have no emoji).
  const activeWorkspace =
    workspaces.data?.workspaces.find(
      (w) => w.active && !spansEveryWorkspace(w.id),
    ) ?? null;
  // Snapshot the collection being edited when the dialog opens, so a background
  // workspace switch (which clears activeCollection) can't yank the dialog out
  // from under the user mid-edit and leave `pointer-events: none` stuck on <body>.
  const [editCollection, setEditCollection] = useState<UserCollection | null>(
    null,
  );
  // Same snapshot rationale as editCollection: hold the workspace being edited so a
  // background switch can't pull the dialog out from under the user mid-edit.
  const [editWorkspace, setEditWorkspace] = useState<WorkspaceInfo | null>(
    null,
  );

  // The "show by folder" option works inside one real workspace: over "All",
  // a collection or a paired PC's workspace the file view is drawn flat (see
  // isFolderView).
  const workspaceId = status.data?.workspaceId ?? null;
  const folderAvailable =
    (status.data?.ready ?? false) &&
    !!workspaceId &&
    !spansEveryWorkspace(workspaceId) &&
    !workspaceId.startsWith(COLLECTION_ID_PREFIX) &&
    !isRemoteId(workspaceId);
  const folderView = isFolderView({ byFolder, folderAvailable, view });
  // The one way the option changes, from the header and the command menu.
  const toggleByFolder = useCallback(
    () => setByFolder((on) => !on),
    [setByFolder],
  );
  const folderNav = useFolderNav(workspaceId);
  // With nothing narrowing the list a folder shows its own contents (child
  // folders as cards, then its direct files); a search or filter covers
  // everything below it instead, as a flat result.
  const folderSearching = folderView && hasFilterConditions(queryFilter);
  // The folder rides on the query sent, never on `filter` itself: that state
  // is what Discover opens with, which scopes to the folder its own way. The
  // filter bar reads the folder back through `filterValue` instead.
  // The timeline orders the list itself, by its axis: the sort rides on the
  // query the same way, and the filter keeps the one the other views use.
  const timeline = useTimelineView({
    view,
    workspaceId,
    filter: queryFilter,
  });
  const searchQuery = useMemo<SearchQuery>(
    () =>
      view === "timeline"
        ? timeline.searchQuery
        : folderView
          ? {
              ...queryFilter,
              folder: { path: folderNav.path, recursive: folderSearching },
            }
          : queryFilter,
    [
      queryFilter,
      view,
      timeline.searchQuery,
      folderView,
      folderNav.path,
      folderSearching,
    ],
  );

  // The graph has no folder form (see hasFolderForm): a folder opened from
  // outside the list — a saved search that carries one, "show in library" —
  // would be dropped without a word there, so it leaves the graph for the grid.
  const showByFolder = useCallback(
    (on: boolean) => {
      setByFolder(on);
      if (on) setViewMode((v) => (hasFolderForm(v) ? v : "grid"));
    },
    [setByFolder, setViewMode],
  );

  const { filterValue, onFilterChange, onApplySaved, onApplyRecent } =
    useFolderFilter({
      folderView,
      folderNav,
      filter,
      setFilter,
      setByFolder: showByFolder,
    });
  const heatmap = useHeatmapFilter({ filterValue, onFilterChange });

  // Out of Home to a list: All, on these conditions and nothing else. They
  // change only once the switch is made, so a failed one changes nothing.
  const { mutate: goToAll } = useMutation({
    mutationFn: async (next: SearchQuery) => {
      await api.workspaceSwitch(ALL_ID);
      setFilter(next);
      // The timeline and the graph have an order of their own.
      if (next.sort)
        setViewMode((v) => (v === "timeline" || v === "graph" ? "grid" : v));
    },
    onSuccess: () => invalidateWorkspaceScoped(qc),
  });
  const homeNav = useHomeNav();
  const suggested = useSuggestions(false).data;
  // For listeners registered once: set while a search has to leave Home.
  const leaveHomeRef = useRef<((next: SearchQuery) => void) | null>(null);
  useEffect(() => {
    leaveHomeRef.current = homeActive ? goToAll : null;
  }, [homeActive, goToAll]);

  // For listeners registered once (see onShowMatchingFiles below).
  const onFilterChangeRef = useRef(onFilterChange);
  useEffect(() => {
    onFilterChangeRef.current = onFilterChange;
  }, [onFilterChange]);
  // What the heatmap counts over: the filter, within the folder shown and
  // everything below it — what the list becomes once a day narrows it (a
  // condition turns a folder's own files into a search of its subtree).
  const heatmapQuery = useMemo<SearchQuery>(
    () =>
      folderView
        ? { ...queryFilter, folder: { path: folderNav.path, recursive: true } }
        : queryFilter,
    [queryFilter, folderView, folderNav.path],
  );

  // Include the workspace ID in the key so switching workspaces (incl. "All") refetches separately.
  const search = useFilesSearch(
    status.data?.workspaceId,
    searchQuery,
    (status.data?.ready ?? false) && !homeActive,
    timeline.anchor,
    true, // keepWhileTyping: the fetch callbacks below hold paging meanwhile
  );

  const folderListing = useQuery({
    queryKey: ["folders_list", workspaceId, folderNav.path],
    queryFn: () => api.foldersList(workspaceId ?? "", folderNav.path),
    // Not while searching: the results are flat, with no cards or summary.
    enabled: folderView && !!workspaceId && !folderSearching,
  });
  // The folder shown can disappear under the view (deleted, renamed, all of
  // it excluded); the main process answers with its nearest remaining
  // ancestor, and the view moves there.
  const listedPath = folderListing.data?.path;
  const { replace: replaceFolder } = folderNav;
  useEffect(() => {
    if (listedPath == null || listedPath === folderNav.path) return;
    replaceFolder(listedPath);
    toast.info(t("folder.moved"), { id: "folder-moved" });
  }, [listedPath, folderNav.path, replaceFolder, t]);
  const folderEntries =
    folderView && !folderSearching ? folderListing.data?.folders : undefined;
  // By folder, the view waits for the folders as well as the files: drawing
  // the files first would push them down (and move keyboard focus) when the
  // folders arrive, or flash the empty state for a folder of folders.
  const listLoading =
    (search.isLoading ||
      (folderView && !folderSearching && folderListing.isLoading)) &&
    (status.data?.ready ?? false);
  useStartupTimings(status.data, {
    shown: homeActive || (search.isSuccess && !listLoading),
    failed: search.isError,
  });
  // Picking a folder selects every file below it (see SelectionContext).
  const expandFolders = useCallback(
    (paths: string[]) => api.folderFiles(workspaceId ?? "", paths),
    [workspaceId],
  );
  // A bulk edit has the selection read its rows again (see SelectionContext).
  const readFiles = useCallback(
    (rows: FileRow[]) => readInBulkBatches(rows, api.filesByIds),
    [],
  );

  const items = useMemo(
    () => search.data?.pages.flatMap((p) => p.items) ?? [],
    [search.data],
  );
  const listOffset = filesSearchListOffset(search.data?.pageParams);

  // What the view is showing, for the status bar (see useListCounts):
  // browsing a folder, its own files and child folders; narrowed by a search
  // or filter, the files loaded so far ("+" while more pages remain); with
  // nothing narrowing it, the whole scope (null: the status bar's total).
  const browsing =
    folderView && !folderSearching && listedPath === folderNav.path;
  const narrowed =
    !homeActive && (folderView || hasFilterConditions(queryFilter));
  const listCounts = useMemo<ListCounts>(
    () =>
      browsing && folderListing.data
        ? {
            files: folderListing.data.fileCount,
            more: false,
            folders: folderListing.data.folders.length,
          }
        : {
            files: narrowed ? listOffset + items.length : null,
            more: narrowed && !!search.hasNextPage,
            folders: null,
          },
    [
      browsing,
      folderListing.data,
      narrowed,
      listOffset,
      items.length,
      search.hasNextPage,
    ],
  );
  useEffect(() => {
    setListCounts(listCounts);
  }, [listCounts]);
  useEffect(() => () => setListCounts(null), []);
  // Browsing by folder, the playlist and Discovery both draw from the whole
  // folder, not just the direct files the list shows (see useFolderPlaylist).
  // Its size is known from the listing: the direct files plus every child
  // folder's (recursive) count.
  const subtreeCount =
    browsing && folderListing.data
      ? folderListing.data.fileCount +
        folderListing.data.folders.reduce((n, f) => n + f.count, 0)
      : null;
  // Nothing to play or pick from means no entry point at all, rather than a
  // player or queue that opens onto an empty screen (spec FR-016). The two
  // buttons share it: they draw from the same pool.
  const hasPool =
    (status.data?.ready ?? false) &&
    (homeActive ? (suggested?.length ?? 0) : (subtreeCount ?? items.length)) >
      0;

  // The playlist's order while browsing by folder: everything below the
  // folder, in the list's chosen sort — by name when none is chosen, which
  // plays folder by folder. Fetched only while the player is open.

  // The player, or the detail view it detoured to (`from=player`, and the
  // files stepped to from there), is open: only then is the folder's playing
  // order worth fetching.
  const playing =
    location.pathname.startsWith("/play") ||
    (location.pathname.startsWith("/file/") &&
      walksPlaybackOrder(new URLSearchParams(location.search)));
  const { subtreeFilter, playlistNav } = useFolderPlaylist({
    workspaceId: status.data?.workspaceId,
    ready: status.data?.ready ?? false,
    filter: queryFilter,
    folderView,
    path: folderNav.path,
    browsing,
    playing,
  });

  // Discovery covers what the list does, and on Home everything.
  const discoverHref = discoverPath(homeActive ? NO_CONDITIONS : subtreeFilter);

  // Drag-to-reorder edits the collection's own item order, so it is offered only
  // where that order is both stored (a collection) and visible (manual sort).
  const manualSort = filter.sort === MANUAL_SORT;
  // (The timeline shows its own order whatever the sort says; the filmstrip
  // shows the order but its rows are not dragged.)
  const reorderCollectionId =
    activeCollection &&
    manualSort &&
    view !== "timeline" &&
    view !== "filmstrip"
      ? activeCollection.id
      : null;

  // Manual order belongs to a collection. Leaving one would otherwise leave the
  // sort set to a value the picker no longer offers — a blank control over a
  // list the main process has quietly fallen back to the default order for.
  useEffect(() => {
    if (collectionScopeId || !manualSort) return;
    // Settles in one pass: clearing the sort makes manualSort false, so the
    // guard above stops the next run.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFilter((f) => {
      const next = { ...f };
      delete next.sort;
      delete next.sortDir;
      return next;
    });
  }, [collectionScopeId, manualSort]);
  const reorder = useMemo(
    () =>
      reorderCollectionId
        ? {
            onReorder: (next: FileRow[]) => {
              // Patch the loaded pages first so the drop lands instantly, then
              // persist. Only the loaded window is described; the main process
              // rearranges exactly those slots and leaves the rest alone.
              qc.setQueryData<InfiniteData<SearchResult>>(
                ["files_search", status.data?.workspaceId ?? null, searchQuery],
                (prev) => {
                  if (!prev) return prev;
                  let at = 0;
                  const pages = prev.pages.map((page) => ({
                    ...page,
                    items: page.items.map(() => next[at++]),
                  }));
                  return { ...prev, pages };
                },
              );
              const order = next.map((f) => ({
                workspaceId: f.workspaceId,
                fileId: f.id,
              }));
              patchCollectionItemOrder(qc, reorderCollectionId, order);
              void api
                .collectionReorderItems(reorderCollectionId, order)
                .catch(() => {
                  // Fall back to the stored order if the write did not land.
                  void qc.invalidateQueries({ queryKey: ["files_search"] });
                  void qc.invalidateQueries({
                    queryKey: ["workspaces_list"],
                  });
                });
            },
          }
        : undefined,
    [reorderCollectionId, qc, searchQuery, status.data?.workspaceId],
  );

  // Keyboard focus navigation in the views (arrow keys between cards) runs only
  // while nothing else can want those keys: no detail/settings/discover route
  // open — a docked side peek included, its player takes the arrows — and no
  // help/command overlay on top.
  // An immersive view that is not a route (the image comparison, opened from
  // the selection bar) covers the list as a routed modal does.
  const immersiveOpen = useImmersiveViewOpen();
  const navActive =
    location.pathname === "/" &&
    !helpOpen &&
    !helpListOpen &&
    !commandOpen &&
    !immersiveOpen;

  // Folder view moves (back / up), while the list is in front — a docked side
  // peek included it is not, as its player owns those keys.
  const { onMouseUp: onListMouseUp } = useFolderNavKeys({
    active: folderView && navActive,
    goBack: folderNav.goBack,
    goUp: folderNav.goUp,
  });

  useEffect(() => {
    document.title = status.data?.root
      ? `${appName()} — ${status.data.root}`
      : appName();
  }, [status.data?.root]);

  // On thumb:done, bump the version for that id to force the thumbnail to reload.
  // Events arrive dozens of times per second during bulk thumbnail generation and
  // each state update re-renders the whole Home tree, so coalesce them into one
  // update per flush window instead of one per event.
  const pendingThumbs = useRef(new Map<string, number>());
  // Read by the flush below, which must stay reference-stable.
  const folderViewRef = useRef(folderView);
  useEffect(() => {
    folderViewRef.current = folderView;
  }, [folderView]);
  const thumbFlushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A folder card's mosaic prefers files that already have a thumbnail, so the
  // listing is re-read as thumbnails land — but at most every
  // FOLDER_REFRESH_MS: a listing costs far more than the 100ms flush, and one
  // query worker serves the file list too.
  const folderRefreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleFolderRefresh = useCallback(() => {
    if (folderRefreshTimer.current) return;
    folderRefreshTimer.current = setTimeout(() => {
      folderRefreshTimer.current = null;
      if (folderViewRef.current) {
        void qc.invalidateQueries({ queryKey: ["folders_list"] });
      }
    }, FOLDER_REFRESH_MS);
  }, [qc]);
  useEffect(
    () => () => {
      if (thumbFlushTimer.current) clearTimeout(thumbFlushTimer.current);
      if (folderRefreshTimer.current) clearTimeout(folderRefreshTimer.current);
    },
    [],
  );
  const onThumbDone = useCallback(
    (event: ThumbDone) => {
      const key = event.workspaceId
        ? mediaSortId({ workspaceId: event.workspaceId, id: event.id })
        : String(event.id);
      const pending = pendingThumbs.current;
      pending.set(key, (pending.get(key) ?? 0) + 1);
      if (thumbFlushTimer.current) return;
      thumbFlushTimer.current = setTimeout(() => {
        thumbFlushTimer.current = null;
        const batch = pendingThumbs.current;
        pendingThumbs.current = new Map();
        // Straight to the thumbnails of those files: nothing above them
        // re-renders (see thumbVersionStore).
        bumpThumbVersions(batch);
        if (folderViewRef.current) scheduleFolderRefresh();
      }, 100);
    },
    [scheduleFolderRefresh],
  );

  // Recent searches for the command menu. A query that narrows nothing is
  // ignored there (see pushRecentSearch), and so is the one the list opened
  // with: the default saved search was not searched for, and would otherwise
  // head the recents after every launch.
  useEffect(() => {
    if (filter === openedWith) return;
    const timer = window.setTimeout(
      () => recordRecentSearch(filter),
      RECENT_SEARCH_SETTLE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [filter, openedWith]);

  // Stabilize the reference so MediaCard's memo stays effective.
  // A click AND-appends an exact tag condition rather than overwriting the
  // free-text box, which used to also match file names.
  // The click handler has to stay reference-stable for MediaCard's memo, but it
  // also needs the current filter to tell "added" from "already there". A ref
  // synced in an effect gives it both; an updater cannot, because dispatching an
  // event from one is a side effect StrictMode would run twice.
  const filterRef = useRef(filter);
  useEffect(() => {
    filterRef.current = filter;
  }, [filter]);
  const onTagClick = useCallback((token: string) => {
    const current = filterRef.current;
    const next = addSearchTokens(current, [token]);
    // Same reference means the condition was already there. Point at the chip
    // instead of doing nothing, which reads as a dead click.
    if (next === current) highlightSearchToken(token);
    else setFilter(next);
  }, []);

  // After a scan, whether the list or Home shows the files. refetch() runs a
  // disabled query too, so it is not for Home. Of Home's random draws only the
  // suggestions: Discovery may be open on one of its own.
  const { refetch: refetchSearch } = search;
  // Which one is read when it runs: the scan listener below asks about
  // unreadable folders each time it is set up, so this must not change.
  const refreshFiles = useCallback(() => {
    const status = qc.getQueryData<AppStatus>(["app_status"]);
    if (status?.workspaceId !== HOME_ID) void refetchSearch();
    void qc.invalidateQueries({ queryKey: ["files_search", HOME_ID] });
    void qc.invalidateQueries({ queryKey: SUGGESTIONS_KEY });
    void qc.invalidateQueries({ queryKey: UNREADABLE_KEY });
  }, [refetchSearch, qc]);

  // Refresh search results for every scan path (startup, workspace add/switch, manual scan).
  useEffect(() => {
    const unlisten = events.onScanDone((done) => {
      setScanning(false);
      void status.refetch();
      refreshFiles();
      // Suggestions drawn while a first scan was still finding files stay the
      // few they were (see useSuggestions): forget them, to be drawn again.
      const drawn = qc.getQueryData<FileRow[]>(SUGGESTIONS_KEY);
      if (done.stats.inserted > 0 && drawn && drawn.length < HOME_QUERY_LIMIT)
        void qc.resetQueries({ queryKey: SUGGESTIONS_KEY });
      // Folders appear, fill up and empty out with a scan like files do.
      void qc.invalidateQueries({ queryKey: ["folders_list"] });
      void qc.invalidateQueries({ queryKey: ["graph_build"] });
      void qc.invalidateQueries({ queryKey: ["activity_days"] });
      void qc.invalidateQueries({ queryKey: ["timeline_counts"] });
      // A scan can add tags (new files, the derived-tag backfill), so a tag
      // screen left open would otherwise show a stale catalog.
      void qc.invalidateQueries({ queryKey: ["tags_list_all"] });
      void qc.invalidateQueries({ queryKey: EXT_CATALOG_QUERY_KEY });
      // Files go missing and come back with a scan, and a workspace is left
      // out of the missing list while it is being scanned.
      void qc.invalidateQueries({ queryKey: ["missing_files"] });
      const mode = manualScanJobs.current.get(done.jobId);
      manualScanJobs.current.delete(done.jobId);
      notifyScanDone(done, mode);
    });
    // Listening now; a scan that failed before (the startup scan can
    // finish before this view mounts) is asked about instead.
    void api
      .scanUnreadableWorkspaces()
      .then((ids) => ids.forEach(notifyRootUnreadable))
      .catch(() => {});
    return unlisten;
    // status is a react-query result; only its stable `refetch` is used.
    // Depending on the whole object would re-subscribe the listener every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshFiles, status.refetch, notifyScanDone, notifyRootUnreadable]);

  // Empty-state add button (the rail's "+" lives in WorkspaceRail). Mirror its
  // toast + scan-job tracking so the first workspace also notifies on add/sync.
  const onAddWorkspace = async () => {
    const r = await api.workspaceAdd();
    if (r.added) {
      toast.success(t("workspace.addedToast"));
      if (r.scanJobId) manualScanJobs.current.set(r.scanJobId, "scan");
    }
  };

  const onScan = async (includeExcluded = false, rebuild = false) => {
    setScanning(true);
    try {
      const jobId = await api.scanStart(includeExcluded, rebuild);
      if (!jobId) {
        setScanning(false);
        toast.error(
          t(
            status.data?.ready ? "home.scanAlreadyRunning" : "home.noWorkspace",
          ),
          { id: "scan-start-unavailable" },
        );
        return;
      }
      manualScanJobs.current.set(
        jobId,
        rebuild ? "rebuild" : includeExcluded ? "resync" : "scan",
      );
      // Reflect into the list shortly after the walk (items appear gradually as the walk completes, so poll lightly).
      setTimeout(refreshFiles, 800);
    } catch (error) {
      setScanning(false);
      toast.error(t("home.scanStartFailed"), {
        id: "scan-start-failed",
        description: error instanceof Error ? error.message : String(error),
      });
    }
  };

  // Rebuild discards the file index and thumbnails and rescans from scratch. Manual
  // metadata (favorites/ratings/tags/history) is keyed independently and is preserved.
  const onRebuild = async () => {
    const ok = await confirm({
      title: t("home.rebuildIndex"),
      message: t("home.rebuildConfirm"),
    });
    if (ok) void onScan(false, true);
  };

  const openDiscover = useCallback(() => {
    clearHomeOrder();
    void navigate(discoverHref);
  }, [discoverHref, navigate]);

  const onSeeAll = useCallback(
    (conditions: SearchQuery | null, files: FileRow[]) => {
      if (conditions) {
        goToAll(conditions);
        return;
      }
      openFromHome(qc, files);
      void navigate(discoverHref);
    },
    [goToAll, qc, navigate, discoverHref],
  );

  const openTags = useCallback(() => {
    void navigate("/tags");
  }, [navigate]);

  const openSettings = useCallback(() => {
    void navigate("/settings");
  }, [navigate]);

  const openDevTools = useCallback(() => {
    void api.openDevTools();
  }, []);

  // Delegate infinite scroll to MediaGrid's virtualization (last-row detection).
  // Depend on the stable react-query method (not the whole `search` result object,
  // which is a new reference every render) so the memoized views don't re-render.
  // Not while the previous search's rows stand in for the new one's (see
  // useFilesSearch): their pages belong to the other query.
  const placeholder = search.isPlaceholderData;
  const fetchNextPage = useCallback(() => {
    if (!placeholder) void search.fetchNextPage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.fetchNextPage, placeholder]);

  const fetchPreviousPage = useCallback(() => {
    if (!placeholder) void search.fetchPreviousPage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.fetchPreviousPage, placeholder]);

  // The detail view and the player under the Outlet read this. A fresh object
  // on every render of Home (each thumbnail flush, every keystroke in the
  // search box) would re-render the whole of whichever is open, video player
  // included, even though nothing they show has moved.
  const {
    hasNextPage,
    isFetchingNextPage,
    hasPreviousPage,
    isFetchingPreviousPage,
    isLoading: searchLoading,
  } = search;
  const mediaNav = useMemo<MediaNav>(
    () => ({
      items,
      listOffset,
      fetchNextPage,
      // Not while the previous search stands in: stepping past its end would
      // wait on a page that is never fetched, then jump once the new results
      // land.
      hasNextPage: hasNextPage && !placeholder,
      isFetchingNextPage,
      fetchPreviousPage,
      hasPreviousPage: hasPreviousPage && !placeholder,
      isFetchingPreviousPage,
      isLoading: searchLoading,
    }),
    [
      items,
      listOffset,
      fetchNextPage,
      hasNextPage,
      isFetchingNextPage,
      fetchPreviousPage,
      hasPreviousPage,
      isFetchingPreviousPage,
      searchLoading,
      placeholder,
    ],
  );

  // "?" opens the shortcuts overlay (works over any screen; ignored while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (helpOpen) return;
      if (isTyping()) return;
      if (isHelpKey(e)) {
        e.preventDefault();
        setHelpOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [helpOpen]);

  // List-level keyboard: "/" focuses search, page keys scroll the list.
  // Only while the list is foreground: no detail/settings/discover modal on
  // top — or the detail docked beside it as a side peek, which leaves the
  // list in use. (Card focus navigation stays off then: its arrow keys would
  // fight the player's.)
  const peekDocked = usePeekDocked();
  const listShortcutsActive =
    (location.pathname === "/" || peekDocked) && !immersiveOpen;
  // The file the docked peek shows, which the list marks and scrolls to,
  // resolved to a workspace the same way the detail does.
  const peekFileId = peekDocked
    ? matchPath("/file/:id", location.pathname)?.params.id
    : undefined;
  const peekFileKey = peekFileId
    ? mediaSortId({
        workspaceId: fileWorkspaceId(
          new URLSearchParams(location.search).get("ws"),
          status.data?.workspaceId,
        ),
        id: Number(peekFileId),
      })
    : undefined;

  // The tours of the list, and of Home, run on it bare only: no routed modal, overlay or menu on top
  // (the same condition as the views' keyboard navigation, navActive).
  const frontScreen = homeActive ? "home" : "list";
  useEffect(() => {
    reportScreen(frontScreen, navActive);
    return () => reportScreen(frontScreen, false);
  }, [frontScreen, navActive, reportScreen]);
  useEffect(() => {
    if (!listShortcutsActive) return;
    const onKey = (e: KeyboardEvent) => {
      if (helpOpen) return;
      const el = document.activeElement as HTMLElement | null;
      const typing = isTyping();
      const b = NAV_BINDINGS[keybindingPreset];
      if (matchAny(e, b.focusSearch)) {
        // Let the key type normally if a field already has focus.
        if (typing) return;
        e.preventDefault();
        // The search is typed in the command menu (SearchTrigger).
        setCommandOpen(true);
        return;
      }
      if (typing) return;
      // Page keys pressed with focus inside the docked side peek page the
      // peek's own content (the browser default), not the list beside it.
      if (el?.closest('[data-presentation="peek"]')) return;
      if (matchAny(e, b.pageDown)) {
        e.preventDefault();
        // A held key turns whole pages; a press eases one along.
        if (e.repeat) turnListPage(1);
        else scrollListByPage(1);
      } else if (matchAny(e, b.pageUp)) {
        e.preventDefault();
        if (e.repeat) turnListPage(-1);
        else scrollListByPage(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [listShortcutsActive, keybindingPreset, helpOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping()) return;
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyK") {
        e.preventDefault();
        setCommandOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const unCommand = onOpenCommandMenu(() => setCommandOpen(true));
    const unHelp = onOpenHelp(() => setHelpListOpen(true));
    const unShortcuts = onOpenShortcuts(() => setHelpOpen(true));
    // The tag screen is a child route, so it asks the list to filter rather than
    // reaching into this component's state.
    // From Home, which shows none of the list's conditions, it starts afresh.
    const unApplyTags = onApplyTagFilter((tokens) => {
      const leave = leaveHomeRef.current;
      if (leave) leave(addSearchTokens(NO_CONDITIONS, tokens));
      else setFilter((f) => addSearchTokens(f, tokens));
    });
    const unSearch = onSearchLibrary((tokens) => {
      const leave = leaveHomeRef.current;
      if (leave) leave(replaceSearchTokens(NO_CONDITIONS, tokens));
      else setFilter((f) => replaceSearchTokens(f, tokens));
    });
    // Through onFilterChange, which leaves the folder browsed for the root
    // when the folder is not part of what it is handed.
    const unShow = onShowMatchingFiles((tokens) => {
      const leave = leaveHomeRef.current;
      if (leave) {
        leave(replaceSearchTokens(NO_CONDITIONS, tokens));
        return;
      }
      const { sort, sortDir } = filterRef.current;
      onFilterChangeRef.current(replaceSearchTokens({ sort, sortDir }, tokens));
    });
    return () => {
      unCommand();
      unHelp();
      unShortcuts();
      unApplyTags();
      unSearch();
      unShow();
    };
  }, []);

  // Esc on the bare list screen closes the window (hides to tray). Only when
  // nothing else consumes Esc: no child-route modal, no overlay/dialog/popup
  // open, and no field focused. Snapshot the "something is open" check
  // synchronously (before Esc-handlers dismiss it), then defer the close past
  // the other keydown listeners so any handler that claimed this Esc via
  // preventDefault can still veto.
  // Closing is two-step: the first Esc only arms and shows a hint toast; a
  // second Esc within ESC_CLOSE_CONFIRM_MS actually closes.
  const escCloseArmedUntil = useRef(0);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const typing = isTyping();
      const overlayOpen =
        location.pathname !== "/" ||
        helpOpen ||
        commandOpen ||
        !!editCollection ||
        !!editWorkspace ||
        // Radix dialogs/popups (confirm, dropdowns, …) and other modals.
        !!document.querySelector(
          '[role="dialog"], [role="alertdialog"], [data-state="open"]',
        );
      if (typing || overlayOpen) {
        escCloseArmedUntil.current = 0;
        return;
      }
      setTimeout(() => {
        if (e.defaultPrevented) return;
        if (Date.now() <= escCloseArmedUntil.current) {
          escCloseArmedUntil.current = 0;
          toast.dismiss("esc-close");
          void api.windowClose();
        } else {
          escCloseArmedUntil.current = Date.now() + ESC_CLOSE_CONFIRM_MS;
          toast.info(t("home.escCloseHint"), {
            id: "esc-close",
            duration: ESC_CLOSE_CONFIRM_MS,
          });
        }
      }, 0);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    location.pathname,
    helpOpen,
    commandOpen,
    editCollection,
    editWorkspace,
    t,
  ]);

  // Changing it scrolls the list back to its top, as another folder does.
  const listResetKey = folderView ? `folder:${folderNav.path}` : undefined;
  // The grid and the list keep the previous results on screen while only the
  // search text changes (useFilesSearch's keepWhileTyping), so nothing
  // remounts them: a new search has to send them back to the top itself.
  const viewResetKey = `${listResetKey ?? ""}|${queryFilter.q ?? ""}`;
  // Names the list on screen: the workspace, how it is browsed and the filter.
  const listScope = `${status.data?.workspaceId ?? ""}|${view === "graph" ? "graph" : view === "timeline" ? `timeline:${timeline.axis}` : (listResetKey ?? "flat")}|${JSON.stringify(queryFilter)}`;
  // A pass the playlist parked belongs to the list it was playing. Once the
  // list becomes another one it is dropped, so nothing (the pet's "Resume
  // playback") can pick it back up and graft the new list onto the old queue.
  useEffect(() => dropPass, [listScope]);

  return (
    <div className="flex h-full flex-col">
      <HomeHeader
        home={
          homeActive ? { editing: editingHome, onEdit: setEditingHome } : null
        }
        root={status.data?.root}
        rootFetched={status.isFetched}
        collection={activeCollection}
        onEditCollection={() => setEditCollection(activeCollection)}
        workspace={remote ? null : activeWorkspace}
        onEditWorkspace={() => setEditWorkspace(activeWorkspace)}
        view={view}
        onSetView={setViewMode}
        folderView={folderView}
        onToggleByFolder={toggleByFolder}
        folderAvailable={folderAvailable}
        scanning={scanning}
        ready={status.data?.ready ?? false}
        onScan={() => void onScan()}
        onScanWithDeleted={() => void onScan(true)}
        onRebuild={() => void onRebuild()}
        search={
          <SearchTrigger
            value={homeActive ? NO_CONDITIONS : filterValue}
            onChange={homeActive ? goToAll : onFilterChange}
            placeholder={searchPlaceholder}
          />
        }
        remote={remote}
        remoteWorkspaceId={status.data?.workspaceId}
        t={t}
      />

      {/* Selectable: this carries the raw main-process error users report. */}
      {status.data?.initError && (
        <div className="select-text border-b border-border bg-destructive px-4 py-2 text-sm text-destructive-foreground">
          <p>{t("home.initError", { msg: status.data.initError })}</p>
          {status.data.initErrorKind === "schema_mismatch" && (
            <p className="mt-1 text-xs">
              {t("home.initErrorSchemaMismatchHelp")}
            </p>
          )}
        </div>
      )}

      {!homeActive && (
        <FilterBar
          value={filterValue}
          onChange={onFilterChange}
          manualSortAvailable={!!collectionScopeId}
          sortNote={view === "timeline" ? t("timeline.sortLocked") : undefined}
          workspaceId={folderAvailable ? workspaceId : null}
          onApplySaved={onApplySaved}
          onToggleHeatmap={heatmap.toggle}
          heatmapOpen={heatmap.open}
        />
      )}

      {/* The heatmap: a panel under the filter bar, over whichever view is
          shown. It counts what the list would hold (the folder shown
          included) and writes the days picked into the filter. */}
      {!homeActive && heatmap.open && (status.data?.ready ?? false) && (
        // Under the list's state screen while a paired PC can't be reached.
        <RemoteStateGate quiet>
          <HeatmapView
            scope={status.data?.workspaceId ?? ""}
            query={heatmapQuery}
            ready={!!status.data?.workspaceId}
            metric={heatmap.metric}
            onMetricChange={heatmap.setMetric}
            onRangeChange={heatmap.pickRange}
          />
        </RemoteStateGate>
      )}

      {folderView && (
        <FolderHeader
          workspaceId={workspaceId ?? undefined}
          rootLabel={activeWorkspace?.label ?? t("folder.root")}
          path={folderNav.path}
          onNavigate={folderNav.goTo}
          canGoBack={folderNav.canGoBack}
          onBack={folderNav.goBack}
          onUp={folderNav.goUp}
          onOpenInFileManager={() =>
            folderPathActions.openInFileManager(
              workspaceId ?? "",
              folderNav.path,
            )
          }
          onCopyPath={() =>
            folderPathActions.copyPath(workspaceId ?? "", folderNav.path)
          }
          summary={
            // What the folder itself holds; a search shows its own results.
            // (and only once the listing is the folder named: a vanished
            // folder is answered with an ancestor until the view moves there).
            !folderSearching && folderListing.data?.path === folderNav.path
              ? t("folder.summary", {
                  folders: folderListing.data.folders.length,
                  files: folderListing.data.fileCount,
                })
              : undefined
          }
        />
      )}

      <ScanProgress onThumbDone={onThumbDone} wsId={status.data?.workspaceId} />

      {/* The list row: the detail side peek (see MediaModal) docks here as a
          flex sibling of the list, under the header and filter bar and above
          the player and status bars, and the list narrows to make room. */}
      {/* The scope key drops the selection when the list itself changes
          (workspace, folder or filter), but not while paging within one list: rows
          picked under a different list are off screen, and a bulk edit that
          quietly included them would act on files the user cannot see. */}
      <SelectionProvider
        items={items}
        scope={listScope}
        // Only the folders on screen: once the window has moved past the top
        // neither view draws them, and "select all" must not pick them.
        folders={listOffset === 0 ? folderEntries : undefined}
        expandFolders={expandFolders}
        readFiles={readFiles}
      >
        <div className="relative flex min-h-0 flex-1">
          {/* min-w-60 = the 240px the side peek leaves the list (LIST_MIN_WIDTH
          in usePeekResize); the two must agree. */}
          <main
            id={LIST_MAIN_ID}
            // Home lies under the peek instead: narrowed to what the peek
            // leaves, its modules would rearrange with every file opened.
            // `isolate`: what its cards stack stays below the peek.
            className={cn(
              "min-h-0",
              homeActive ? "absolute inset-0 isolate" : "min-w-60 flex-1",
            )}
            onMouseUp={onListMouseUp}
          >
            {/* A paired PC that can't be used explains itself here, in place
                of every view; the pages over the list stay closed meanwhile
                (appRouter.tsx). */}
            <RemoteStateGate>
              {status.isFetched && !status.data?.ready ? (
                <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-muted">
                  <FolderPlus className="size-10 opacity-60" />
                  <p className="text-sm">{t("home.noWorkspace")}</p>
                  <Button size="sm" onClick={() => void onAddWorkspace()}>
                    <FolderPlus />
                    {t("home.addDirectory")}
                  </Button>
                  <p className="text-xs opacity-70">
                    {t("home.addFromSidebar")}
                  </p>
                </div>
              ) : homeActive ? (
                <Suspense fallback={null}>
                  <HomeView
                    mediaBase={status.data?.mediaBase ?? ""}
                    active={navActive}
                    editing={editingHome}
                    onEdit={setEditingHome}
                    onSeeAll={onSeeAll}
                    onTouch={homeNav.touch}
                  />
                </Suspense>
              ) : view === "graph" ? (
                // Keyed by scope: another workspace or collection is another
                // graph, with its own positions and camera.
                <Suspense fallback={null}>
                  <GraphView
                    key={status.data?.workspaceId ?? ""}
                    scope={status.data?.workspaceId ?? ""}
                    query={queryFilter}
                    ready={
                      (status.data?.ready ?? false) &&
                      !!status.data?.workspaceId
                    }
                    keysActive={navActive}
                    onFilterToken={onTagClick}
                  />
                </Suspense>
              ) : view === "timeline" ? (
                <TimelineView
                  scope={status.data?.workspaceId ?? ""}
                  query={queryFilter}
                  axis={timeline.axis}
                  onAxisChange={timeline.setAxis}
                  ready={
                    (status.data?.ready ?? false) && !!status.data?.workspaceId
                  }
                  items={items}
                  listOffset={listOffset}
                  loading={listLoading}
                  mediaBase={status.data?.mediaBase ?? ""}
                  onTagClick={onTagClick}
                  hasNextPage={search.hasNextPage}
                  fetchNextPage={fetchNextPage}
                  isFetchingNextPage={search.isFetchingNextPage}
                  hasPreviousPage={search.hasPreviousPage}
                  fetchPreviousPage={fetchPreviousPage}
                  isFetchingPreviousPage={search.isFetchingPreviousPage}
                  onAnchor={timeline.onAnchor}
                  navActive={navActive}
                  watchLater={collectionScopeId === WATCH_LATER_ID}
                  peekFileKey={peekFileKey}
                />
              ) : view === "filmstrip" ? (
                <FilmstripView
                  items={items}
                  mediaBase={status.data?.mediaBase ?? ""}
                  workspaceId={status.data?.workspaceId ?? ""}
                  listOffset={listOffset}
                  loading={listLoading}
                  onTagClick={onTagClick}
                  hasNextPage={search.hasNextPage}
                  fetchNextPage={fetchNextPage}
                  isFetchingNextPage={search.isFetchingNextPage}
                  hasPreviousPage={search.hasPreviousPage}
                  fetchPreviousPage={fetchPreviousPage}
                  isFetchingPreviousPage={search.isFetchingPreviousPage}
                  navActive={navActive}
                  watchLater={collectionScopeId === WATCH_LATER_ID}
                  peekFileKey={peekFileKey}
                  resetKey={viewResetKey}
                  decodeSlots={status.data?.decodeSlots}
                />
              ) : view === "list" ? (
                <MediaList
                  items={items}
                  mediaBase={status.data?.mediaBase ?? ""}
                  workspaceId={status.data?.workspaceId ?? ""}
                  listOffset={listOffset}
                  loading={listLoading}
                  onTagClick={onTagClick}
                  hasNextPage={search.hasNextPage}
                  fetchNextPage={fetchNextPage}
                  isFetchingNextPage={search.isFetchingNextPage}
                  hasPreviousPage={search.hasPreviousPage}
                  fetchPreviousPage={fetchPreviousPage}
                  isFetchingPreviousPage={search.isFetchingPreviousPage}
                  navActive={navActive}
                  watchLater={collectionScopeId === WATCH_LATER_ID}
                  reorder={reorder}
                  folders={folderEntries}
                  onOpenFolder={folderNav.enter}
                  resetKey={viewResetKey}
                  inFolder={folderSearching}
                  peekFileKey={peekFileKey}
                />
              ) : (
                // By folder, either view gets the folders ahead of the files
                // (folders is unset otherwise).
                <MediaGrid
                  items={items}
                  mediaBase={status.data?.mediaBase ?? ""}
                  workspaceId={status.data?.workspaceId ?? ""}
                  listOffset={listOffset}
                  loading={listLoading}
                  onTagClick={onTagClick}
                  hasNextPage={search.hasNextPage}
                  fetchNextPage={fetchNextPage}
                  isFetchingNextPage={search.isFetchingNextPage}
                  hasPreviousPage={search.hasPreviousPage}
                  fetchPreviousPage={fetchPreviousPage}
                  isFetchingPreviousPage={search.isFetchingPreviousPage}
                  navActive={navActive}
                  watchLater={collectionScopeId === WATCH_LATER_ID}
                  reorder={reorder}
                  folders={folderEntries}
                  onOpenFolder={folderNav.enter}
                  resetKey={viewResetKey}
                  inFolder={folderSearching}
                  peekFileKey={peekFileKey}
                />
              )}
            </RemoteStateGate>
          </main>

          {/* The /file/:id detail overlays here — as a modal over the window or as
          a side peek docked to this list area (the list stays mounted either
          way). Share the current list order so the detail can step prev/next. */}
          <MediaNavProvider value={homeActive ? homeNav.nav : mediaNav}>
            <PlaylistNavProvider value={playlistNav}>
              <Outlet />
            </PlaylistNavProvider>
          </MediaNavProvider>

          {/* The graph has no cards to pick; entering it also drops the
              selection (see the scope key above). */}
          {view !== "graph" && <SelectionLayer active={navActive} />}
        </div>

        {/* Inside the selection provider: its file actions act on the
            selection when there is one. */}
        <CommandMenu
          open={commandOpen}
          onOpenChange={setCommandOpen}
          ready={status.data?.ready ?? false}
          scanning={scanning}
          devToolsEnabled={status.data?.devMode ?? false}
          onScan={(includeExcluded) => void onScan(includeExcluded)}
          onRebuild={() => void onRebuild()}
          onSetView={setViewMode}
          onToggleByFolder={toggleByFolder}
          onToggleHeatmap={heatmap.toggle}
          heatmapOpen={heatmap.open}
          folderView={folderView}
          folderAvailable={folderAvailable && hasFolderForm(view)}
          onDiscover={openDiscover}
          canDiscover={hasPool}
          onTags={openTags}
          onHistory={() => void navigate("/history")}
          onDuplicates={() => void navigate("/duplicates")}
          onAutoTag={() => void navigate("/auto-tag")}
          onSettings={openSettings}
          onHelp={() => setHelpOpen(true)}
          onOpenDevTools={openDevTools}
          listActions={!homeActive}
          onApplySearch={
            homeActive
              ? (query) => goToAll(recallRecentSearch(query, NO_CONDITIONS))
              : onApplyRecent
          }
          onApplySaved={(saved) => {
            // One with a folder opens in the folder's workspace, as from a list.
            if (homeActive && !saved.query.folder) goToAll(saved.query);
            else onApplySaved(saved);
          }}
          onSearch={(q) =>
            homeActive
              ? goToAll(q ? { q } : NO_CONDITIONS)
              : onFilterChange({ ...filterValue, q: q || undefined })
          }
          onSearchNext={homeActive ? (q) => setFilter({ q }) : undefined}
          filter={homeActive ? NO_CONDITIONS : filterValue}
          onFilterChange={homeActive ? goToAll : onFilterChange}
          fileActionsAvailable={location.pathname === "/"}
          searchPlaceholder={searchPlaceholder}
        />
      </SelectionProvider>

      {/* The two FABs, wrapped so the side peek can publish its width on this
          element alone (see PEEK_INSET_DOCK_PROPS) rather than on <html>. */}
      <div className="contents" {...PEEK_INSET_DOCK_PROPS}>
        {/* Play the list as a playlist. No params: the player reads the very list
          order shared through MediaNavContext below, so whatever sort/filter is
          on screen is what plays — collection, Watch Later or plain search.
          Browsing by folder it plays the whole folder instead (PlaylistNav).
          Accent-filled like the discovery button beside it: both start a way of
          watching, and neither is subordinate to the other. */}
        {/* Not on Home, which has no single list to play. */}
        {!homeActive && (
          <Link
            to="/play"
            data-tour="playlist-play"
            title={t("playlist.start")}
            aria-label={t("playlist.start")}
            aria-disabled={!hasPool}
            tabIndex={hasPool ? undefined : -1}
            className={cn(
              // Stacked above the discovery button; both lift together when the
              // audio player bar is showing, and both move left of the detail
              // side peek while it is docked (each variable is 0 otherwise).
              "fixed bottom-[calc(6rem+var(--meguri-player-bar-inset))] right-[calc(1.25rem+var(--meguri-peek-inset))] z-30 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xl shadow-black/25 transition hover:scale-105 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              !hasPool && "pointer-events-none opacity-45",
            )}
          >
            <PlayCircle className="size-6" />
          </Link>
        )}

        <Link
          to={discoverHref}
          onClick={clearHomeOrder}
          data-tour="discover"
          title={t("discover.title")}
          aria-label={t("discover.title")}
          aria-disabled={!hasPool}
          tabIndex={hasPool ? undefined : -1}
          className={cn(
            // Lifted clear of the audio player bar when one is showing (the
            // variable is 0 otherwise, keeping the original offset).
            "fixed bottom-[calc(1.25rem+var(--meguri-player-bar-inset))] right-[calc(1.25rem+var(--meguri-peek-inset))] z-30 flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xl shadow-black/25 transition hover:scale-105 hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            !hasPool && "pointer-events-none opacity-45",
          )}
        >
          <Sparkles className="size-6" />
        </Link>
      </div>

      {/* The zabuton pet. It sits below the routed modals in the stacking
          order, so their backdrop covers it — and it rests while one does.
          Docked as a side peek the detail leaves the list in use, pet included. */}
      <Pet
        active={listShortcutsActive}
        hasPool={hasPool}
        onDiscover={openDiscover}
      />

      <HelpDialog
        open={helpListOpen}
        onOpenChange={setHelpListOpen}
        onShortcuts={() => setHelpOpen(true)}
      />

      {helpOpen && (
        <ShortcutsOverlay
          onClose={() => setHelpOpen(false)}
          onOpenSettings={openSettings}
        />
      )}

      <CollectionEditDialog
        open={!!editCollection}
        onOpenChange={(open) => {
          if (!open) setEditCollection(null);
        }}
        collection={editCollection}
      />

      <WorkspaceEditDialog
        open={!!editWorkspace}
        onOpenChange={(open) => {
          if (!open) setEditWorkspace(null);
        }}
        workspace={editWorkspace}
      />
    </div>
  );
}

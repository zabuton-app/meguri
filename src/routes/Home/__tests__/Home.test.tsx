import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { Route, Routes } from "react-router";
import "@/test/mockVirtualizer";
import Home from "@/routes/Home";
import MediaDetail from "@/routes/MediaDetail";
import { parkPass, peekPass } from "@/routes/Player/detour";
import { holdPeekDocked } from "@/routes/MediaDetail/peekDocked";
import {
  defaultAppStatus,
  defaultWorkspacesList,
  sampleFileDetail,
  sampleFileRow,
  sampleTags,
  WS_ID,
} from "@/test/fixtures";
import { renderWithProviders } from "@/test/renderWithProviders";
import {
  applyTagFilter,
  showFolderInLibrary,
  showMatchingFiles,
} from "@/lib/ui-events";
import { smartCollectionsQuery } from "@/hooks/useSmartCollections";
import type { SmartCollection } from "@/lib/smartCollections";
import { createTestQueryClient } from "@/test/renderWithProviders";
import { useMediaNav, usePlaylistNav } from "@/components/MediaNavContext";
import { getListCounts } from "@/hooks/useListCounts";
import {
  getRecentSearches,
  resetRecentSearchesForTest,
} from "@/hooks/useRecentSearches";
import { RECENT_SEARCHES_KEY } from "@/lib/recentSearches";
import {
  BY_FOLDER_KEY,
  TIMELINE_AXIS_KEY,
  HEATMAP_METRIC_KEY,
  HEATMAP_OPEN_KEY,
  VIEW_KEY,
} from "@/routes/Home/utils";
import { addDays, daySeconds, formatDay } from "@shared/day";
import { formatDate } from "@/lib/dates";

const mocks = vi.hoisted(() => ({
  appStatus: vi.fn(),
  workspacesList: vi.fn(),
  filesSearch: vi.fn(),
  activityDays: vi.fn<(input: unknown) => Promise<unknown>>(),
  timelineCounts: vi.fn<(input: unknown) => Promise<unknown>>(),
  fileGet: vi.fn(),
  fileSetFavorite: vi.fn(),
  fileSetRating: vi.fn(),
  fileRecordPlay: vi.fn(),
  scanStart: vi.fn(),
  workspaceStats: vi.fn(),
  foldersList: vi.fn<(ws: string, path: string) => Promise<unknown>>(),
  folderFiles: vi.fn<(ws: string, paths: string[]) => Promise<unknown>>(),
  folderOpenInFileManager:
    vi.fn<(ws: string, path: string) => Promise<unknown>>(),
  folderCopyPath: vi.fn<(ws: string, path: string) => Promise<unknown>>(),
  workspaceSwitch: vi.fn<(id: string) => Promise<unknown>>(),
  scanUnreadableWorkspaces: vi.fn<() => Promise<string[]>>(),
}));

// The saved searches main holds; reset before each test.
const smart = vi.hoisted(() => {
  const state = {
    collections: [] as SmartCollection[],
    defaultId: null as string | null,
    list: vi.fn(),
  };
  return state;
});

// The scan:done listeners Home subscribes, for a test to fire.
const scanDone = vi.hoisted(() => ({
  handlers: [] as ((done: unknown) => void)[],
}));

// Toasts are asserted on the call: no Toaster is mounted in these tests.
const toasts = vi.hoisted(() => ({
  error: vi.fn(),
  info: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
}));
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), toasts),
  Toaster: () => null,
}));

vi.mock("@/ipc/client", () => ({
  api: {
    appStatus: () => mocks.appStatus(),
    workspacesList: () => mocks.workspacesList(),
    filesSearch: (query: unknown) => mocks.filesSearch(query),
    activityDays: (input: unknown) => mocks.activityDays(input),
    timelineCounts: (input: unknown) => mocks.timelineCounts(input),
    fileGet: (id: number, ws: string) => mocks.fileGet(id, ws),
    fileSetFavorite: (...args: unknown[]) => mocks.fileSetFavorite(...args),
    fileSetRating: (...args: unknown[]) => mocks.fileSetRating(...args),
    fileRecordPlay: (...args: unknown[]) => mocks.fileRecordPlay(...args),
    scanStart: (...args: unknown[]) => mocks.scanStart(...args),
    scanUnreadableWorkspaces: () => mocks.scanUnreadableWorkspaces(),
    workspaceStats: () => mocks.workspaceStats(),
    foldersList: (ws: string, path: string) => mocks.foldersList(ws, path),
    folderFiles: (ws: string, paths: string[]) => mocks.folderFiles(ws, paths),
    folderOpenInFileManager: (ws: string, path: string) =>
      mocks.folderOpenInFileManager(ws, path),
    folderCopyPath: (ws: string, path: string) =>
      mocks.folderCopyPath(ws, path),
    workspaceSwitch: (id: string) => mocks.workspaceSwitch(id),
    smartCollectionsList: () => smart.list(),
    tagsList: vi.fn().mockResolvedValue([]),
    openExternal: vi.fn().mockResolvedValue(undefined),
    openFolder: vi.fn().mockResolvedValue(undefined),
    copyFilePath: vi.fn().mockResolvedValue(undefined),
    bookmarkAdd: vi.fn().mockResolvedValue(null),
    bookmarkRemove: vi.fn().mockResolvedValue(undefined),
    thumbSetOffset: vi.fn().mockResolvedValue({ thumbOffsetSec: null }),
    fileAddTag: vi.fn().mockResolvedValue(undefined),
    fileRemoveTag: vi.fn().mockResolvedValue(undefined),
    fileDeleteFromIndex: vi.fn().mockResolvedValue({ id: 1 }),
    collectionAddFile: vi.fn().mockResolvedValue(undefined),
    collectionRemoveFile: vi.fn().mockResolvedValue(undefined),
  },
  events: {
    onThumbDone: vi.fn().mockReturnValue(() => {}),
    onScanDone: (cb: (done: unknown) => void) => {
      scanDone.handlers.push(cb);
      return () => {};
    },
    onScanProgress: vi.fn().mockReturnValue(() => {}),
    onWorkspaceChanged: vi.fn().mockReturnValue(() => {}),
  },
  ALL_ID: "__all__",
  COLLECTION_ID_PREFIX: "collection:",
  collectionTarget: (id: string) => `collection:${id}`,
}));

// The graph view needs WebGL (not in jsdom); what matters here is when Home
// shows it and what it hands over.
const graphView = vi.hoisted(() => ({
  props: null as null | Record<string, unknown>,
}));
vi.mock("@/graph/GraphView", () => ({
  GraphView: (props: Record<string, unknown>) => {
    graphView.props = props;
    return <div data-testid="graph-view" />;
  },
}));

beforeEach(() => {
  smart.collections = [];
  smart.defaultId = null;
  smart.list.mockImplementation(() =>
    Promise.resolve({
      collections: smart.collections,
      defaultId: smart.defaultId,
      needsImport: false,
    }),
  );
});

/** Renders once the saved searches are loaded, as renderApp does. */
async function renderAfterSmartCollections() {
  const queryClient = createTestQueryClient();
  await queryClient.prefetchQuery({ ...smartCollectionsQuery, retry: false });
  return renderWithProviders(<AppRoutes />, { queryClient });
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Home />}>
        <Route path="file/:id" element={<MediaDetail />} />
        <Route path="play" element={<PlaylistProbe />} />
      </Route>
    </Routes>
  );
}

/** Stands in for the player: shows the order it would play. */
function PlaylistProbe() {
  const playlist = usePlaylistNav();
  const list = useMediaNav();
  const nav = playlist ?? list;
  return (
    <div data-testid="playlist-probe">
      {playlist ? "own:" : "list:"}
      {nav?.items.map((f) => f.relPath).join(",")}
    </div>
  );
}

describe("Home + MediaDetail integration", () => {
  beforeEach(() => {
    mocks.appStatus.mockResolvedValue(defaultAppStatus);
    mocks.workspacesList.mockResolvedValue(defaultWorkspacesList);
    mocks.filesSearch.mockResolvedValue({
      items: [sampleFileRow],
      nextCursor: null,
    });
    mocks.fileGet.mockResolvedValue(sampleFileDetail);
    mocks.fileSetFavorite.mockResolvedValue(undefined);
    mocks.fileSetRating.mockResolvedValue(undefined);
    mocks.fileRecordPlay.mockResolvedValue(undefined);
    mocks.scanStart.mockResolvedValue(null);
    mocks.scanUnreadableWorkspaces.mockResolvedValue([]);
    mocks.workspaceStats.mockResolvedValue({ fileCount: 1, lastScanAt: null });
  });

  const STATS = {
    inserted: 0,
    updated: 0,
    moved: 0,
    deleted: 0,
    unchanged: 0,
    skipped: 0,
  };
  const fireScanDone = (done: Record<string, unknown>) => {
    for (const fire of scanDone.handlers) {
      fire({ jobId: "job-1", stats: STATS, ...done });
    }
  };
  const renderReady = async () => {
    scanDone.handlers.length = 0;
    const { queryClient } = renderWithProviders(<AppRoutes />);
    await waitFor(() => {
      expect(queryClient.getQueryData(["workspaces_list"])).toBeTruthy();
      expect(scanDone.handlers.length).toBeGreaterThan(0);
    });
  };

  it("names a scan exclusion pattern that did not finish as the cause", async () => {
    await renderReady();
    fireScanDone({
      error: true,
      errorReason: "exclusion-stuck",
      workspaceId: WS_ID,
    });
    await waitFor(() =>
      expect(toasts.error).toHaveBeenCalledWith(
        "A scan exclusion pattern took too long to run",
        expect.objectContaining({
          description:
            "Nothing was scanned. Change or remove it in Settings → Scan.",
        }),
      ),
    );
  });

  describe("a workspace folder that could not be read", () => {
    const fireUnreadable = (workspaceId: string) =>
      fireScanDone({
        error: true,
        errorReason: "root-unreadable",
        workspaceId,
      });

    it("names the workspace", async () => {
      await renderReady();
      fireUnreadable(WS_ID);
      await waitFor(() => expect(toasts.error).toHaveBeenCalled());
      expect(String(toasts.error.mock.calls.at(-1)?.[0])).toBe(
        'The folder of "Media" could not be reached',
      );
    });

    it("tells about a failure from before the view was listening", async () => {
      mocks.scanUnreadableWorkspaces.mockResolvedValue([WS_ID]);
      renderWithProviders(<AppRoutes />);
      await waitFor(() =>
        expect(toasts.error).toHaveBeenCalledWith(
          'The folder of "Media" could not be reached',
          expect.objectContaining({ id: `scan-root-unreadable:${WS_ID}` }),
        ),
      );
    });

    it("keeps one notice per workspace", async () => {
      await renderReady();
      fireUnreadable(WS_ID);
      fireUnreadable("ws-other");
      await waitFor(() => expect(toasts.error).toHaveBeenCalledTimes(2));
      const ids = toasts.error.mock.calls.map(
        (c) => (c[1] as { id: string }).id,
      );
      expect(new Set(ids).size).toBe(2);
    });

    it("says it without a name when the workspace is not known", async () => {
      await renderReady();
      fireUnreadable("ws-gone");
      await waitFor(() => expect(toasts.error).toHaveBeenCalled());
      expect(String(toasts.error.mock.calls.at(-1)?.[0])).toBe(
        "The workspace folder could not be reached",
      );
    });
  });

  describe("folders or files a scan could not read", () => {
    const fireSkipped = (workspaceId: string, skipped: number) =>
      fireScanDone({ stats: { ...STATS, skipped }, workspaceId });
    beforeEach(() => {
      toasts.warning.mockClear();
      toasts.success.mockClear();
    });

    it("names the workspace and the count, also for an automatic scan", async () => {
      await renderReady();
      fireSkipped(WS_ID, 3);
      await waitFor(() =>
        expect(toasts.warning).toHaveBeenCalledWith(
          'Skipped 3 folders or files in "Media" that could not be read',
          expect.objectContaining({ id: `scan-skipped:${WS_ID}` }),
        ),
      );
      expect(toasts.success).not.toHaveBeenCalled();
    });

    it("says it without a name when the workspace is not known", async () => {
      await renderReady();
      fireSkipped("ws-gone", 1);
      await waitFor(() =>
        expect(toasts.warning).toHaveBeenCalledWith(
          "Skipped 1 folder or file that could not be read",
          expect.anything(),
        ),
      );
    });

    it("leaves it to the cancel notice when the scan was aborted", async () => {
      await renderReady();
      fireScanDone({
        stats: { ...STATS, skipped: 2 },
        aborted: true,
        workspaceId: WS_ID,
      });
      await waitFor(() => expect(toasts.info).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 50));
      expect(toasts.warning).not.toHaveBeenCalled();
    });

    it("stays quiet when nothing was skipped", async () => {
      await renderReady();
      fireSkipped(WS_ID, 0);
      // Let the name lookup a notice would wait on settle first.
      await new Promise((r) => setTimeout(r, 50));
      expect(toasts.warning).not.toHaveBeenCalled();
    });
  });

  it("lists files on Home and opens MediaDetail from a grid link", async () => {
    renderWithProviders(<AppRoutes />);

    await waitFor(() => {
      expect(screen.getByText("sample.mp4")).toBeTruthy();
    });

    // Click the grid tile's link specifically (the header also contains links).
    fireEvent.click(screen.getByText("sample.mp4").closest("a")!);

    await waitFor(() => {
      expect(screen.getByRole("dialog")).toBeTruthy();
      expect(screen.getByRole("heading", { name: "sample.mp4" })).toBeTruthy();
    });
    expect(mocks.fileGet).toHaveBeenCalledWith(1, WS_ID);
  });

  it("toggles favorite from MediaDetail and patches react-query caches", async () => {
    const { queryClient } = renderWithProviders(<AppRoutes />, {
      route: `/file/1?ws=${WS_ID}`,
    });

    queryClient.setQueryData(["files_search", WS_ID, {}], {
      pages: [{ items: [{ ...sampleFileRow, favorite: 0 }], nextCursor: null }],
      pageParams: [undefined],
    });

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "sample.mp4" })).toBeTruthy();
    });

    const favBtn = within(screen.getByRole("dialog")).getByRole("button", {
      name: "Add to favorites",
    });
    fireEvent.click(favBtn);

    await waitFor(() =>
      expect(mocks.fileSetFavorite).toHaveBeenCalledWith(1, WS_ID, true),
    );

    const search = queryClient.getQueryData<{
      pages: { items: { favorite: number }[] }[];
    }>(["files_search", WS_ID, {}]);
    expect(search?.pages[0].items[0].favorite).toBe(1);
  });

  describe("tag chips", () => {
    beforeEach(() => {
      mocks.filesSearch.mockResolvedValue({
        items: [{ ...sampleFileRow, tags: sampleTags }],
        nextCursor: null,
      });
    });

    /** The most recent files_search query the component issued. */
    function lastQuery(): Record<string, unknown> {
      const calls = mocks.filesSearch.mock.calls;
      return calls[calls.length - 1][0] as Record<string, unknown>;
    }

    it("hides auto-meta tags from the cards but keeps manual ones", async () => {
      renderWithProviders(<AppRoutes />);
      await waitFor(() => expect(screen.getByText("beach")).toBeTruthy());
      // The metadata classifier emits several tags per file; they would crowd out
      // the manual ones in the card's single scrolling chip row.
      expect(screen.queryByText("res:")).toBeNull();
    });

    it("hides by source, not by namespace", async () => {
      mocks.filesSearch.mockResolvedValue({
        items: [
          {
            ...sampleFileRow,
            tags: [
              ...sampleTags,
              {
                id: 12,
                name: "a24",
                namespace: "studio",
                source: "auto-name",
                score: null,
              },
            ],
          },
        ],
        nextCursor: null,
      });
      renderWithProviders(<AppRoutes />);
      // A namespaced tag from a source that is not in LIST_HIDDEN_SOURCES still
      // renders — hiding is about the source's verbosity, not the namespace.
      expect(await screen.findByText("a24")).toBeTruthy();
      expect(screen.getByText("studio:")).toBeTruthy();
      expect(screen.queryByText("res:")).toBeNull();
    });

    it("puts an exact-tag directive in the search box, not the bare word", async () => {
      renderWithProviders(<AppRoutes />);
      await waitFor(() => expect(screen.getByText("beach")).toBeTruthy());

      fireEvent.click(screen.getByText("beach"));

      // The condition is exact — a bare "beach" would also hit files merely
      // named that — and it is visible in the search box, as a chip rather than
      // as raw text the user could break in half.
      await waitFor(() => expect(lastQuery().q).toBe("tag:beach"));
      const search = document.querySelector<HTMLElement>(
        '[data-slot="search-trigger"]',
      )!;
      const chip = within(search).getByTitle("Tags: beach");
      expect(chip.dataset.slot).toBe("search-chip");
    });

    it("does not duplicate a condition when the same tag is clicked twice", async () => {
      renderWithProviders(<AppRoutes />);
      fireEvent.click(await screen.findByText("beach"));
      await waitFor(() => expect(lastQuery().q).toBe("tag:beach"));

      // The chip re-renders once the refetch settles; clicking it again is a no-op.
      // On the card: the list stays on screen while the search refetches, so
      // the search box's new chip reads "beach" too.
      fireEvent.click(
        await within(await screen.findByTestId("media-card")).findByText(
          "beach",
        ),
      );
      await waitFor(() => expect(lastQuery().q).toBe("tag:beach"));
    });

    it("drops a parked playlist pass once the list becomes another one", async () => {
      renderWithProviders(<AppRoutes />);
      const tag = await screen.findByText("beach");
      // Parked on this list: it survives the list merely re-rendering.
      parkPass({
        queue: {} as Parameters<typeof parkPass>[0]["queue"],
        key: `${sampleFileRow.workspaceId}:${sampleFileRow.id}`,
        sec: 0,
      });
      expect(peekPass()).not.toBeNull();

      fireEvent.click(tag);
      await waitFor(() => expect(lastQuery().q).toBe("tag:beach"));
      expect(peekPass()).toBeNull();
    });

    it("points at the existing chip when the tag is already a condition", async () => {
      renderWithProviders(<AppRoutes />);
      fireEvent.click(await screen.findByText("beach"));
      const chip = await screen.findByTitle("Tags: beach");
      expect(chip.dataset.selected).toBeUndefined();

      // A second click adds nothing, so without this it reads as a dead click.
      fireEvent.click(
        await within(await screen.findByTestId("media-card")).findByText(
          "beach",
        ),
      );
      await waitFor(() =>
        expect(
          document
            .querySelector('[data-slot="search-chip"]')
            ?.getAttribute("data-selected"),
        ).toBe("true"),
      );
      // The search text reaches the query once it settles (useSettledFilter).
      await waitFor(() => expect(lastQuery().q).toBe("tag:beach"));
    });

    it("removes the directive as a whole from the search box", async () => {
      renderWithProviders(<AppRoutes />);
      fireEvent.click(await screen.findByText("beach"));

      // A directive only means anything whole, so it is removed whole — one
      // click, no half-deleted `tag:bea` left behind as a substring search.
      const chip = await screen.findByTitle("Tags: beach");
      fireEvent.click(within(chip).getByRole("button"));

      await waitFor(() => expect(lastQuery().q).toBeUndefined());
    });
  });

  it("filters the library from a tag in the detail view", async () => {
    mocks.fileGet.mockResolvedValue({ ...sampleFileDetail, tags: sampleTags });
    renderWithProviders(<AppRoutes />, { route: `/file/1?ws=${WS_ID}` });

    // The detail pane is the one place generated tags are visible, so it is also
    // where they can be clicked.
    fireEvent.click(await screen.findByText("4k"));

    await waitFor(() => {
      const calls = mocks.filesSearch.mock.calls;
      // The bare value: category vocabularies are disjoint, so `tag:4k` is
      // unambiguous and reads better than `tag:res:4k`.
      expect((calls[calls.length - 1][0] as Record<string, unknown>).q).toBe(
        "tag:4k",
      );
    });
    // Filtering only makes sense with the library visible, so the modal closes.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("filters by a manual tag from the detail view", async () => {
    mocks.fileGet.mockResolvedValue({ ...sampleFileDetail, tags: sampleTags });
    renderWithProviders(<AppRoutes />, { route: `/file/1?ws=${WS_ID}` });

    fireEvent.click(await screen.findByText("beach"));

    await waitFor(() => {
      const last = mocks.filesSearch.mock.calls.at(-1)![0] as Record<
        string,
        unknown
      >;
      expect(last.q).toBe("tag:beach");
    });
  });

  // FR-014: the detail screen's existing collection dropdown lists all collections,
  // so the seeded Watch Later shows up there alongside user collections with no
  // extra wiring. Locked in here so a future filter can't silently drop it.
  it("lists Watch Later in the detail view's collection menu", async () => {
    mocks.workspacesList.mockResolvedValue({
      ...defaultWorkspacesList,
      collections: [
        {
          id: "watch-later",
          name: "Watch Later",
          emoji: "🕒",
          active: false,
          items: [],
          createdAt: 0,
          updatedAt: 0,
          locked: true,
        },
      ],
    });
    renderWithProviders(<AppRoutes />, { route: `/file/1?ws=${WS_ID}` });

    fireEvent.pointerDown(await screen.findByLabelText("Add to collection"), {
      button: 0,
      ctrlKey: false,
      pointerType: "mouse",
    });

    expect(await screen.findByText('Add to "Watch Later"')).toBeTruthy();
  });

  // Watch Later removal rides on "a play was recorded" (see
  // Workspaces.removeFromWatchLater in electron/core/workspaces.ts). Merely
  // opening a video's detail must not record one, or
  // queueing something and peeking at its metadata would silently consume it.
  it("does not record a play when only opening a video detail", async () => {
    renderWithProviders(<AppRoutes />, {
      route: `/file/1?ws=${WS_ID}&autoplay=0`,
    });

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "sample.mp4" })).toBeTruthy();
    });
    expect(mocks.fileRecordPlay).not.toHaveBeenCalled();
  });

  it("marks the file a docked side peek shows in the list, and only then", async () => {
    const peekedCard = () =>
      document.querySelector('[data-testid="media-card"][aria-current="page"]');
    renderWithProviders(<AppRoutes />, { route: `/file/1?ws=${WS_ID}` });
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "sample.mp4" })).toBeTruthy();
    });
    // As a modal the detail covers the list: nothing to mark.
    expect(peekedCard()).toBeNull();

    let release = () => {};
    act(() => {
      release = holdPeekDocked();
    });
    try {
      await waitFor(() =>
        expect(peekedCard()?.textContent).toContain("sample.mp4"),
      );
    } finally {
      act(() => release());
    }
    expect(peekedCard()).toBeNull();
  });

  it("records a play when opening an image detail", async () => {
    mocks.fileGet.mockResolvedValue({
      ...sampleFileDetail,
      kind: "image",
      relPath: "photos/pic.jpg",
      ext: "jpg",
      duration: null,
    });
    renderWithProviders(<AppRoutes />, { route: `/file/1?ws=${WS_ID}` });

    await waitFor(() =>
      expect(mocks.fileRecordPlay).toHaveBeenCalledWith(1, WS_ID, "browser"),
    );
    // A single visit records exactly once despite refetches/re-renders.
    expect(mocks.fileRecordPlay).toHaveBeenCalledTimes(1);
  });
});

describe("Home folder view", () => {
  const movie = {
    name: "Movie",
    path: "Movie",
    count: 3,
    subfolders: 1,
    previews: [sampleFileRow],
  };
  const lastSearch = () => {
    const calls = mocks.filesSearch.mock.calls;
    return calls[calls.length - 1][0] as Record<string, unknown>;
  };

  afterEach(() => {
    localStorage.removeItem(VIEW_KEY);
    localStorage.removeItem(BY_FOLDER_KEY);
  });

  beforeEach(() => {
    localStorage.setItem(VIEW_KEY, "grid");
    localStorage.setItem(BY_FOLDER_KEY, "true");
    mocks.appStatus.mockResolvedValue(defaultAppStatus);
    mocks.workspacesList.mockResolvedValue(defaultWorkspacesList);
    mocks.filesSearch.mockReset();
    mocks.filesSearch.mockResolvedValue({
      items: [sampleFileRow],
      nextCursor: null,
    });
    mocks.foldersList.mockReset();
    mocks.foldersList.mockImplementation((_ws: string, path: string) =>
      Promise.resolve({
        path,
        folders: path === "" ? [movie] : [],
        fileCount: 1,
      }),
    );
    mocks.workspaceStats.mockResolvedValue({ fileCount: 1, lastScanAt: null });
  });

  it("lists the root's folders and direct files, then walks into a folder", async () => {
    renderWithProviders(<AppRoutes />);

    await screen.findByTestId("folder-card");
    expect(lastSearch().folder).toEqual({ path: "", recursive: false });
    expect(mocks.foldersList).toHaveBeenCalledWith(WS_ID, "");
    // The header says what the folder holds: one folder, one direct file.
    expect(await screen.findByText("Folders: 1 · Files: 1")).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: 'Open folder "Movie"' }),
    );

    await waitFor(() =>
      expect(mocks.foldersList).toHaveBeenCalledWith(WS_ID, "Movie"),
    );
    await waitFor(() =>
      expect(lastSearch().folder).toEqual({ path: "Movie", recursive: false }),
    );
    const crumbs = screen.getByRole("navigation", { name: "Folder path" });
    expect(
      within(crumbs)
        .getByRole("button", { name: 'Subfolders of "Movie"' })
        .getAttribute("aria-current"),
    ).toBe("page");

    // Back up through the breadcrumb.
    fireEvent.click(within(crumbs).getByRole("button", { name: "Media" }));
    await waitFor(() =>
      expect(lastSearch().folder).toEqual({ path: "", recursive: false }),
    );
  });

  it("opens a folder when clicking anywhere in its metadata block", async () => {
    renderWithProviders(<AppRoutes />);
    const card = await screen.findByTestId("folder-card");
    const metadata = card.lastElementChild as HTMLElement;
    expect(card.className).toContain("cursor-pointer");

    fireEvent.click(metadata);

    await waitFor(() =>
      expect(mocks.foldersList).toHaveBeenCalledWith(WS_ID, "Movie"),
    );
    expect(
      mocks.foldersList.mock.calls.filter((call) => call[1] === "Movie"),
    ).toHaveLength(1);
  });

  it("opens a folder exactly once when clicking its name", async () => {
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("folder-card");

    fireEvent.click(
      screen.getByRole("button", { name: 'Open folder "Movie"' }),
    );

    await waitFor(() =>
      expect(mocks.foldersList).toHaveBeenCalledWith(WS_ID, "Movie"),
    );
    expect(
      mocks.foldersList.mock.calls.filter((call) => call[1] === "Movie"),
    ).toHaveLength(1);
  });

  it("selects a folder when a modified click lands in its metadata block", async () => {
    renderWithProviders(<AppRoutes />);
    const card = await screen.findByTestId("folder-card");
    const metadata = card.lastElementChild as HTMLElement;

    fireEvent.click(metadata, { ctrlKey: true });

    await waitFor(() =>
      expect(
        screen.getByRole("region", { name: "Selection actions" }),
      ).toBeTruthy(),
    );
    expect(mocks.foldersList).not.toHaveBeenCalledWith(WS_ID, "Movie");
  });

  it("searches everything below the folder, without its folder cards", async () => {
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("folder-card");

    applyTagFilter(["tag:beach"]);

    await waitFor(() =>
      expect(lastSearch().folder).toEqual({ path: "", recursive: true }),
    );
    await waitFor(() => expect(screen.queryByTestId("folder-card")).toBeNull());
    expect(
      screen.getByRole("navigation", { name: "Folder path" }),
    ).toBeTruthy();
  });

  it("shows matching files from the root, the other conditions cleared (#302)", async () => {
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("folder-card");
    fireEvent.click(
      screen.getByRole("button", { name: 'Open folder "Movie"' }),
    );
    await waitFor(() =>
      expect(lastSearch().folder).toEqual({ path: "Movie", recursive: false }),
    );
    applyTagFilter(["tag:beach"]);
    await waitFor(() => expect(lastSearch().q).toBe("tag:beach"));

    showMatchingFiles(["hash:3fa9c1d2"]);

    await waitFor(() => expect(lastSearch().q).toBe("hash:3fa9c1d2"));
    expect(lastSearch().folder).toEqual({ path: "", recursive: true });
  });

  it("moves up when the folder shown has gone away", async () => {
    mocks.foldersList.mockImplementation((_ws: string, path: string) =>
      Promise.resolve({
        path: path === "Movie" ? "" : path,
        folders: path === "" ? [movie] : [],
        fileCount: 1,
      }),
    );
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("folder-card");
    fireEvent.click(
      screen.getByRole("button", { name: 'Open folder "Movie"' }),
    );

    await waitFor(() =>
      expect(mocks.foldersList).toHaveBeenCalledWith(WS_ID, "Movie"),
    );
    await waitFor(() =>
      expect(lastSearch().folder).toEqual({ path: "", recursive: false }),
    );
  });

  it("draws the grid flat over All without forgetting the folder option", async () => {
    mocks.appStatus.mockResolvedValue({
      ...defaultAppStatus,
      root: "All",
      workspaceId: "__all__",
    });
    renderWithProviders(<AppRoutes />);

    await screen.findByText("sample.mp4");
    expect(lastSearch().folder).toBeUndefined();
    expect(mocks.foldersList).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Show by folder" }),
    ).toHaveProperty("disabled", true);
    expect(
      screen
        .getByRole("button", { name: "Grid view" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(localStorage.getItem(BY_FOLDER_KEY)).toBe("true");
  });

  it("drops a grid selection when turning on the folder option at the root", async () => {
    localStorage.setItem(BY_FOLDER_KEY, "false");
    renderWithProviders(<AppRoutes />);
    const name = await screen.findByText("sample.mp4");
    fireEvent.click(name.closest("a")!, { ctrlKey: true });
    expect(
      screen.getByRole("region", { name: "Selection actions" }),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Show by folder" }));

    await screen.findByTestId("folder-card");
    expect(
      screen.queryByRole("region", { name: "Selection actions" }),
    ).toBeNull();
  });

  it("opens the folder shown in the file manager", async () => {
    mocks.folderOpenInFileManager.mockResolvedValue(undefined);
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("folder-card");
    fireEvent.click(
      screen.getByRole("button", { name: 'Open folder "Movie"' }),
    );
    await waitFor(() =>
      expect(mocks.foldersList).toHaveBeenCalledWith(WS_ID, "Movie"),
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Open in file manager" }),
    );
    expect(mocks.folderOpenInFileManager).toHaveBeenCalledWith(WS_ID, "Movie");
  });

  it("says so when the folder cannot be opened", async () => {
    mocks.folderOpenInFileManager.mockRejectedValue(
      new Error("folder not found"),
    );
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("folder-card");
    fireEvent.click(
      screen.getByRole("button", { name: "Open in file manager" }),
    );
    await waitFor(() =>
      expect(toasts.error).toHaveBeenCalledWith(
        "Couldn't open the folder",
        expect.objectContaining({ description: "folder not found" }),
      ),
    );
  });

  it("copies the folder's path and says so", async () => {
    mocks.folderCopyPath.mockResolvedValue(undefined);
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("folder-card");
    fireEvent.click(screen.getByRole("button", { name: "Copy path" }));
    expect(mocks.folderCopyPath).toHaveBeenCalledWith(WS_ID, "");
    await waitFor(() =>
      expect(toasts.success).toHaveBeenCalledWith(
        "Copied the folder path",
        expect.anything(),
      ),
    );
  });

  it("draws the list by folder too, and keeps the option across views", async () => {
    localStorage.setItem(VIEW_KEY, "list");
    renderWithProviders(<AppRoutes />);

    // Folder rows ahead of the direct files, opened like the cards.
    await screen.findByTestId("folder-row");
    expect(lastSearch().folder).toEqual({ path: "", recursive: false });
    fireEvent.click(
      screen.getByRole("button", { name: 'Open folder "Movie"' }),
    );
    await waitFor(() =>
      expect(lastSearch().folder).toEqual({ path: "Movie", recursive: false }),
    );

    // One option for both views: the grid opens by folder, in the same place.
    fireEvent.click(screen.getByRole("button", { name: "Grid view" }));
    await waitFor(() =>
      expect(mocks.foldersList).toHaveBeenLastCalledWith(WS_ID, "Movie"),
    );
    expect(
      screen
        .getByRole("button", { name: "Show by folder" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("toggles the option from the command menu, in the view shown", async () => {
    localStorage.setItem(VIEW_KEY, "list");
    localStorage.setItem(BY_FOLDER_KEY, "false");
    // cmdk scrolls the highlighted option into view; jsdom has no layout.
    if (!("scrollIntoView" in Element.prototype)) {
      Object.defineProperty(Element.prototype, "scrollIntoView", {
        configurable: true,
        value: () => {},
      });
    }
    renderWithProviders(<AppRoutes />);
    await screen.findByText("sample.mp4");

    const run = async (name: string) => {
      fireEvent.keyDown(window, { key: "k", code: "KeyK", ctrlKey: true });
      fireEvent.click(await screen.findByRole("option", { name }));
    };

    // From the list: the list itself is drawn by folder.
    await run("Show by folder");
    await screen.findByTestId("folder-row");
    expect(localStorage.getItem(VIEW_KEY)).toBe("list");

    // Now on, the same command is named for undoing it.
    await run("Stop showing by folder");
    await waitFor(() => expect(screen.queryByTestId("folder-row")).toBeNull());
    expect(localStorage.getItem(BY_FOLDER_KEY)).toBe("false");
  });

  it("reads the folder back as a chip that leaves for the root", async () => {
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("folder-card");
    // Nothing to report at the root.
    expect(screen.queryByText("Folder: Movie")).toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: 'Open folder "Movie"' }),
    );
    const chip = await screen.findByText("Folder: Movie");
    fireEvent.click(
      within(chip.parentElement as HTMLElement).getByRole("button", {
        name: "Remove this filter",
      }),
    );
    await waitFor(() =>
      expect(lastSearch().folder).toEqual({ path: "", recursive: false }),
    );
    expect(screen.queryByText("Folder: Movie")).toBeNull();
  });

  it("clears the folder with every other condition", async () => {
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("folder-card");
    fireEvent.click(
      screen.getByRole("button", { name: 'Open folder "Movie"' }),
    );
    await screen.findByText("Folder: Movie");
    applyTagFilter(["tag:beach"]);
    await waitFor(() =>
      expect(lastSearch()).toMatchObject({
        q: "tag:beach",
        folder: { path: "Movie", recursive: true },
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    await waitFor(() =>
      expect(lastSearch().folder).toEqual({ path: "", recursive: false }),
    );
    expect(lastSearch().q).toBeUndefined();
  });

  it("shows a file's folder from the detail view, turning the option on", async () => {
    localStorage.setItem(BY_FOLDER_KEY, "false");
    mocks.fileGet.mockResolvedValue({
      ...sampleFileDetail,
      relPath: "Movie/2024/sample.mp4",
    });
    renderWithProviders(<AppRoutes />, { route: `/file/1?ws=${WS_ID}` });

    fireEvent.pointerDown(
      await screen.findByRole("button", { name: "More actions" }),
      { button: 0, ctrlKey: false },
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Show folder in library" }),
    );

    await waitFor(() =>
      expect(lastSearch().folder).toEqual({
        path: "Movie/2024",
        recursive: false,
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(localStorage.getItem(BY_FOLDER_KEY)).toBe("true");
    // Already the workspace shown: nothing to switch.
    expect(mocks.workspaceSwitch).not.toHaveBeenCalled();
    const crumbs = screen.getByRole("navigation", { name: "Folder path" });
    expect(
      within(crumbs)
        .getByRole("button", { name: 'Subfolders of "2024"' })
        .getAttribute("aria-current"),
    ).toBe("page");
  });

  it("switches to the file's workspace to show its folder from All", async () => {
    mocks.appStatus.mockResolvedValue({
      ...defaultAppStatus,
      root: "All",
      workspaceId: "__all__",
    });
    mocks.workspaceSwitch.mockReset();
    mocks.workspaceSwitch.mockImplementation(() => {
      mocks.appStatus.mockResolvedValue(defaultAppStatus);
      return Promise.resolve(undefined);
    });
    renderWithProviders(<AppRoutes />);
    await screen.findByText("sample.mp4");

    showFolderInLibrary({ workspaceId: WS_ID, path: "Movie" });

    await waitFor(() =>
      expect(mocks.workspaceSwitch).toHaveBeenCalledWith(WS_ID),
    );
    await waitFor(() =>
      expect(lastSearch().folder).toEqual({ path: "Movie", recursive: false }),
    );
  });

  it("says so when the workspace to show cannot be switched to", async () => {
    mocks.appStatus.mockResolvedValue({
      ...defaultAppStatus,
      root: "All",
      workspaceId: "__all__",
    });
    mocks.workspaceSwitch.mockReset();
    mocks.workspaceSwitch.mockRejectedValue(new Error("gone"));
    toasts.error.mockClear();
    renderWithProviders(<AppRoutes />);
    await screen.findByText("sample.mp4");

    localStorage.setItem(BY_FOLDER_KEY, "false");
    showFolderInLibrary({ workspaceId: "ws-other", path: "Movie" });

    await waitFor(() =>
      expect(toasts.error).toHaveBeenCalledWith(
        "Couldn't show the folder",
        expect.objectContaining({ description: "gone" }),
      ),
    );
    // Nothing changed on the way: the option stays as it was.
    expect(localStorage.getItem(BY_FOLDER_KEY)).toBe("false");
  });

  it("says so, without switching, when the workspace to show is gone", async () => {
    mocks.appStatus.mockResolvedValue({
      ...defaultAppStatus,
      root: "All",
      workspaceId: "__all__",
    });
    mocks.workspaceSwitch.mockReset();
    toasts.error.mockClear();
    localStorage.setItem(BY_FOLDER_KEY, "false");
    renderWithProviders(<AppRoutes />);
    await screen.findByText("sample.mp4");
    // The rail's list is what tells a removed workspace apart.
    await waitFor(() => expect(mocks.workspacesList).toHaveBeenCalled());

    showFolderInLibrary({ workspaceId: "ws-removed", path: "Movie" });

    await waitFor(() =>
      expect(toasts.error).toHaveBeenCalledWith(
        "Couldn't show the folder",
        expect.objectContaining({
          description: "The workspace is no longer available",
        }),
      ),
    );
    // workspace_switch would not refuse it, and would rescan the active one.
    expect(mocks.workspaceSwitch).not.toHaveBeenCalled();
    expect(localStorage.getItem(BY_FOLDER_KEY)).toBe("false");
  });

  it("says so when the switch leaves another workspace active", async () => {
    mocks.appStatus.mockResolvedValue({
      ...defaultAppStatus,
      root: "All",
      workspaceId: "__all__",
    });
    mocks.workspaceSwitch.mockReset();
    // Listed, but gone by the time of the switch: All stays active.
    mocks.workspaceSwitch.mockResolvedValue(undefined);
    toasts.error.mockClear();
    localStorage.setItem(BY_FOLDER_KEY, "false");
    renderWithProviders(<AppRoutes />);
    await screen.findByText("sample.mp4");

    showFolderInLibrary({ workspaceId: "ws-other", path: "Movie" });

    await waitFor(() =>
      expect(toasts.error).toHaveBeenCalledWith(
        "Couldn't show the folder",
        expect.objectContaining({
          description: "The workspace is no longer available",
        }),
      ),
    );
    expect(localStorage.getItem(BY_FOLDER_KEY)).toBe("false");
    expect(lastSearch().folder).toBeUndefined();
  });

  it("switches back when a later request asks for the workspace a slow switch leaves", async () => {
    let release: () => void = () => {};
    mocks.workspaceSwitch.mockReset();
    mocks.workspaceSwitch.mockImplementation((id: string) => {
      if (id === "ws-other") {
        return new Promise((resolve) => {
          release = () => {
            mocks.appStatus.mockResolvedValue({
              ...defaultAppStatus,
              workspaceId: "ws-other",
            });
            resolve(undefined);
          };
        });
      }
      mocks.appStatus.mockResolvedValue(defaultAppStatus);
      return Promise.resolve(undefined);
    });
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("folder-card");
    await waitFor(() => expect(mocks.workspacesList).toHaveBeenCalled());

    // From the workspace shown: first another one (slow), then back here.
    showFolderInLibrary({ workspaceId: "ws-other", path: "Clips" });
    await waitFor(() =>
      expect(mocks.workspaceSwitch).toHaveBeenCalledWith("ws-other"),
    );
    showFolderInLibrary({ workspaceId: WS_ID, path: "Movie" });
    release();

    // The later request waits the switch out, then switches back.
    await waitFor(() =>
      expect(mocks.workspaceSwitch).toHaveBeenLastCalledWith(WS_ID),
    );
    await waitFor(() =>
      expect(lastSearch().folder).toEqual({ path: "Movie", recursive: false }),
    );
  });

  it("drops a pending request once the user has moved on", async () => {
    let release: () => void = () => {};
    mocks.foldersList.mockImplementation((_ws: string, path: string) =>
      path === "Deep"
        ? new Promise((resolve) => {
            release = () => resolve({ path, folders: [], fileCount: 1 });
          })
        : Promise.resolve({
            path,
            folders: path === "" ? [movie] : [],
            fileCount: 1,
          }),
    );
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("folder-card");

    showFolderInLibrary({ workspaceId: WS_ID, path: "Deep" });
    await waitFor(() =>
      expect(mocks.foldersList).toHaveBeenCalledWith(WS_ID, "Deep"),
    );
    fireEvent.click(
      screen.getByRole("button", { name: 'Open folder "Movie"' }),
    );
    await waitFor(() =>
      expect(lastSearch().folder).toEqual({ path: "Movie", recursive: false }),
    );
    release();

    await new Promise((r) => setTimeout(r, 50));
    expect(lastSearch().folder).toEqual({ path: "Movie", recursive: false });
  });

  it("finishes a switch the user moved on from in the workspace being left", async () => {
    let release: () => void = () => {};
    mocks.workspaceSwitch.mockReset();
    mocks.workspaceSwitch.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => {
            mocks.appStatus.mockResolvedValue({
              ...defaultAppStatus,
              workspaceId: "ws-other",
            });
            resolve(undefined);
          };
        }),
    );
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("folder-card");
    await waitFor(() => expect(mocks.workspacesList).toHaveBeenCalled());

    showFolderInLibrary({ workspaceId: "ws-other", path: "Clips" });
    await waitFor(() =>
      expect(mocks.workspaceSwitch).toHaveBeenCalledWith("ws-other"),
    );
    // A move in the workspace being left, while the switch is under way.
    fireEvent.click(
      screen.getByRole("button", { name: 'Open folder "Movie"' }),
    );
    release();

    // The switch cannot be taken back, so the request finishes where it went
    // rather than leaving ws-other active at its root.
    await waitFor(() =>
      expect(mocks.foldersList).toHaveBeenCalledWith("ws-other", "Clips"),
    );
    await waitFor(() =>
      expect(lastSearch().folder).toEqual({ path: "Clips", recursive: false }),
    );
  });

  it("goes nowhere when the folder to open cannot be resolved", async () => {
    mocks.foldersList.mockImplementation((_ws: string, path: string) =>
      path === "Movie/Old"
        ? Promise.reject(new Error("worker down"))
        : Promise.resolve({
            path,
            folders: path === "" ? [movie] : [],
            fileCount: 1,
          }),
    );
    toasts.error.mockClear();
    smart.collections = [
      {
        id: "1",
        name: "Old videos",
        query: {
          kinds: ["video"],
          folder: { path: "Movie/Old", recursive: true },
        },
        workspaceId: WS_ID,
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("folder-card");
    fireEvent.pointerDown(
      screen.getByRole("button", { name: "Smart collections" }),
      { button: 0, ctrlKey: false },
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: /^Old videos/ }),
    );

    // With a condition on, the view would only search the missing folder
    // and never list it — so it is not gone to at all.
    await waitFor(() =>
      expect(toasts.error).toHaveBeenCalledWith(
        "Couldn't show the folder",
        expect.objectContaining({ description: "worker down" }),
      ),
    );
    expect(
      mocks.filesSearch.mock.calls.some(
        ([q]) =>
          (q as { folder?: { path: string } }).folder?.path === "Movie/Old",
      ),
    ).toBe(false);
    expect(screen.queryByText("Folder: Movie/Old")).toBeNull();
  });

  it("returns to the root for a saved search without a folder, even with the option off", async () => {
    smart.collections = [
      {
        id: "1",
        name: "Videos",
        query: { kinds: ["video"] },
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("folder-card");
    fireEvent.click(
      screen.getByRole("button", { name: 'Open folder "Movie"' }),
    );
    await screen.findByText("Folder: Movie");
    fireEvent.click(screen.getByRole("button", { name: "Show by folder" }));
    await waitFor(() => expect(lastSearch().folder).toBeUndefined());

    fireEvent.pointerDown(
      screen.getByRole("button", { name: "Smart collections" }),
      { button: 0, ctrlKey: false },
    );
    fireEvent.click(await screen.findByRole("menuitem", { name: /^Videos/ }));
    await waitFor(() => expect(lastSearch().kinds).toEqual(["video"]));

    // Turning the option back on opens at the root, not at Movie.
    fireEvent.click(screen.getByRole("button", { name: "Show by folder" }));
    await waitFor(() =>
      expect(lastSearch().folder).toEqual({ path: "", recursive: true }),
    );
    expect(screen.queryByText("Folder: Movie")).toBeNull();
  });

  it("opens on the default saved search, without its folder", async () => {
    smart.collections = [
      {
        id: "1",
        name: "Rated old videos",
        query: {
          kinds: ["video"],
          sort: "rating",
          folder: { path: "Movie/Old", recursive: true },
        },
        workspaceId: WS_ID,
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    smart.defaultId = "1";
    await renderAfterSmartCollections();
    await waitFor(() =>
      expect(lastSearch()).toMatchObject({ kinds: ["video"], sort: "rating" }),
    );
    expect(
      mocks.filesSearch.mock.calls.some(
        ([q]) =>
          (q as { folder?: { path: string } }).folder?.path === "Movie/Old",
      ),
    ).toBe(false);
  });

  it("applies the default once it loads, when it failed before the first render", async () => {
    smart.collections = [
      {
        id: "1",
        name: "Videos",
        query: { kinds: ["video"] },
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    smart.defaultId = "1";
    smart.list.mockRejectedValueOnce(new Error("library busy"));
    await renderAfterSmartCollections();
    await waitFor(() =>
      expect(lastSearch()).toMatchObject({ kinds: ["video"] }),
    );
  });

  it("does not count the search it opens on as a recent one", async () => {
    smart.collections = [
      {
        id: "1",
        name: "Videos",
        query: { kinds: ["video"] },
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    smart.defaultId = "1";
    resetRecentSearchesForTest();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await renderAfterSmartCollections();
      await waitFor(() =>
        expect(lastSearch()).toMatchObject({ kinds: ["video"] }),
      );
      // Past the time a search takes to count as one.
      await vi.advanceTimersByTimeAsync(5_000);
      expect(getRecentSearches()).toEqual([]);
    } finally {
      vi.useRealTimers();
      localStorage.removeItem(RECENT_SEARCHES_KEY);
      resetRecentSearchesForTest();
    }
  });

  it("opens a saved search whose folder is gone at its nearest ancestor", async () => {
    // Movie/Old was removed after the search was saved; with a condition on,
    // the view only searches, so the folder is resolved when it is opened.
    mocks.foldersList.mockImplementation((_ws: string, path: string) =>
      Promise.resolve({
        path: path === "Movie/Old" ? "Movie" : path,
        folders: path === "" ? [movie] : [],
        fileCount: 1,
      }),
    );
    toasts.info.mockClear();
    smart.collections = [
      {
        id: "1",
        name: "Old videos",
        query: {
          kinds: ["video"],
          folder: { path: "Movie/Old", recursive: true },
        },
        workspaceId: WS_ID,
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("folder-card");
    fireEvent.pointerDown(
      screen.getByRole("button", { name: "Smart collections" }),
      { button: 0, ctrlKey: false },
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: /^Old videos/ }),
    );

    await waitFor(() =>
      expect(lastSearch()).toMatchObject({
        kinds: ["video"],
        folder: { path: "Movie", recursive: true },
      }),
    );
    expect(toasts.info).toHaveBeenCalledWith(
      "The folder you were viewing is gone, so you were moved up.",
      expect.anything(),
    );
    expect(
      mocks.filesSearch.mock.calls.some(
        ([q]) =>
          (q as { folder?: { path: string } }).folder?.path === "Movie/Old",
      ),
    ).toBe(false);
  });

  it("lets only the latest of two folder requests land", async () => {
    mocks.appStatus.mockResolvedValue({
      ...defaultAppStatus,
      root: "All",
      workspaceId: "__all__",
    });
    let finishSwitch: () => void = () => {};
    mocks.workspaceSwitch.mockReset();
    mocks.workspaceSwitch.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishSwitch = () => {
            mocks.appStatus.mockResolvedValue(defaultAppStatus);
            resolve(undefined);
          };
        }),
    );
    renderWithProviders(<AppRoutes />);
    await screen.findByText("sample.mp4");

    // The first waits on a slow switch; the second is asked for meanwhile.
    showFolderInLibrary({ workspaceId: WS_ID, path: "Movie" });
    const first = finishSwitch;
    showFolderInLibrary({ workspaceId: WS_ID, path: "Photos" });
    finishSwitch();
    await waitFor(() =>
      expect(lastSearch().folder).toEqual({ path: "Photos", recursive: false }),
    );
    first();
    // The earlier request, finishing last, does not pull the view back.
    await new Promise((r) => setTimeout(r, 50));
    expect(lastSearch().folder).toEqual({ path: "Photos", recursive: false });
  });

  it("opens a saved search without a folder at the root", async () => {
    smart.collections = [
      {
        id: "1",
        name: "Videos",
        query: { kinds: ["video"] },
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("folder-card");
    fireEvent.click(
      screen.getByRole("button", { name: 'Open folder "Movie"' }),
    );
    await screen.findByText("Folder: Movie");

    fireEvent.pointerDown(
      screen.getByRole("button", { name: "Smart collections" }),
      { button: 0, ctrlKey: false },
    );
    fireEvent.click(await screen.findByRole("menuitem", { name: /^Videos/ }));

    // Every condition is replaced, the folder included.
    await waitFor(() =>
      expect(lastSearch()).toMatchObject({
        kinds: ["video"],
        folder: { path: "", recursive: true },
      }),
    );
    expect(screen.queryByText("Folder: Movie")).toBeNull();
  });

  it("opens a saved search at its folder", async () => {
    smart.collections = [
      {
        id: "1",
        name: "Movie videos",
        query: { kinds: ["video"], folder: { path: "Movie", recursive: true } },
        workspaceId: WS_ID,
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("folder-card");

    fireEvent.pointerDown(
      screen.getByRole("button", { name: "Smart collections" }),
      { button: 0, ctrlKey: false },
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: /^Movie videos/ }),
    );

    await waitFor(() =>
      expect(lastSearch()).toMatchObject({
        kinds: ["video"],
        folder: { path: "Movie", recursive: true },
      }),
    );
    expect(await screen.findByText("Folder: Movie")).toBeTruthy();
  });

  it("opens Discovery scoped to the folder shown", async () => {
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("folder-card");
    const discover = () =>
      screen.getByRole("link", { name: "Discovery" }).getAttribute("href") ??
      "";
    // At the root the pool is the whole workspace; the root is named anyway
    // so Discovery can say which folder it draws from.
    expect(decodeURIComponent(discover())).toContain(
      '"folder":{"path":"","recursive":true}',
    );

    fireEvent.click(
      screen.getByRole("button", { name: 'Open folder "Movie"' }),
    );
    await waitFor(() =>
      expect(decodeURIComponent(discover())).toContain(
        '"folder":{"path":"Movie","recursive":true}',
      ),
    );
  });

  it("publishes what the view shows for the status bar", async () => {
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("folder-card");
    // Browsing: the folder's own files and folders (the mocked listing has
    // one direct file and one child folder at the root).
    await waitFor(() =>
      expect(getListCounts()).toEqual({ files: 1, more: false, folders: 1 }),
    );

    // Searching inside it: the files loaded so far, no folders.
    applyTagFilter(["tag:beach"]);
    await waitFor(() =>
      expect(getListCounts()).toEqual({ files: 1, more: false, folders: null }),
    );
  });

  it("leaves the count to the total when nothing narrows a flat view", async () => {
    localStorage.setItem(BY_FOLDER_KEY, "false");
    renderWithProviders(<AppRoutes />);
    await screen.findByText("sample.mp4");
    await waitFor(() =>
      expect(getListCounts()).toEqual({
        files: null,
        more: false,
        folders: null,
      }),
    );
  });

  const fab = (name: string) =>
    screen.getByRole("link", { name }).getAttribute("aria-disabled");

  it("enables both buttons for a folder of folders, playing the whole folder", async () => {
    // The root holds no files of its own, only a folder with three.
    mocks.filesSearch.mockImplementation((query: unknown) =>
      Promise.resolve({
        // The playlist's order is the root's whole subtree, by name. The list
        // itself asks for the root's direct files (not recursive).
        items: (query as { folder?: { recursive?: boolean } }).folder?.recursive
          ? [
              { ...sampleFileRow, id: 7, relPath: "Movie/a.mp4" },
              { ...sampleFileRow, id: 8, relPath: "Movie/b.mp4" },
            ]
          : [],
        nextCursor: null,
      }),
    );
    mocks.foldersList.mockResolvedValue({
      path: "",
      folders: [movie],
      fileCount: 0,
    });
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("folder-card");
    await waitFor(() => expect(fab("Play as playlist")).toBe("false"));
    expect(fab("Discovery")).toBe("false");

    fireEvent.click(screen.getByRole("link", { name: "Play as playlist" }));
    await waitFor(() =>
      expect(screen.getByTestId("playlist-probe").textContent).toBe(
        "own:Movie/a.mp4,Movie/b.mp4",
      ),
    );
    expect(lastSearch()).toMatchObject({
      folder: { path: "", recursive: true },
      sort: "name",
      sortDir: "asc",
    });
  });

  it("disables both buttons when there is nothing to draw from", async () => {
    localStorage.setItem(BY_FOLDER_KEY, "false");
    mocks.filesSearch.mockResolvedValue({ items: [], nextCursor: null });
    renderWithProviders(<AppRoutes />);
    await waitFor(() => expect(mocks.filesSearch).toHaveBeenCalled());
    await waitFor(() => expect(fab("Play as playlist")).toBe("true"));
    expect(fab("Discovery")).toBe("true");
  });

  it("plays the list as shown when not browsing by folder", async () => {
    localStorage.setItem(BY_FOLDER_KEY, "false");
    renderWithProviders(<AppRoutes />, { route: "/play" });
    await waitFor(() =>
      expect(screen.getByTestId("playlist-probe").textContent).toBe(
        "list:videos/sample.mp4",
      ),
    );
  });
});

describe("Home graph view", () => {
  afterEach(() => {
    localStorage.removeItem(VIEW_KEY);
    localStorage.removeItem(BY_FOLDER_KEY);
  });

  beforeEach(() => {
    graphView.props = null;
    localStorage.setItem(VIEW_KEY, "grid");
    localStorage.setItem(BY_FOLDER_KEY, "true");
    mocks.appStatus.mockResolvedValue(defaultAppStatus);
    mocks.workspacesList.mockResolvedValue(defaultWorkspacesList);
    mocks.filesSearch.mockReset();
    mocks.filesSearch.mockResolvedValue({
      items: [sampleFileRow],
      nextCursor: null,
    });
    mocks.foldersList.mockReset();
    mocks.foldersList.mockResolvedValue({
      path: "",
      folders: [],
      fileCount: 1,
    });
    mocks.workspaceStats.mockResolvedValue({ fileCount: 1, lastScanAt: null });
  });

  it("leaves the graph for a saved search that carries a folder", async () => {
    // The graph has no folder form: applied there, the folder would be dropped
    // and the graph would show the whole workspace under the search's name.
    localStorage.setItem(VIEW_KEY, "graph");
    smart.collections = [
      {
        id: "1",
        name: "Movie videos",
        query: { kinds: ["video"], folder: { path: "Movie", recursive: true } },
        workspaceId: WS_ID,
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    mocks.foldersList.mockResolvedValue({
      path: "Movie",
      folders: [],
      fileCount: 1,
    });
    renderWithProviders(<AppRoutes />);
    await screen.findByTestId("graph-view");
    fireEvent.pointerDown(
      screen.getByRole("button", { name: "Smart collections" }),
      { button: 0, ctrlKey: false },
    );
    fireEvent.click(
      await screen.findByRole("menuitem", { name: /^Movie videos/ }),
    );
    await waitFor(() => expect(screen.queryByTestId("graph-view")).toBeNull());
    expect(localStorage.getItem(VIEW_KEY)).toBe("grid");
    await waitFor(() =>
      expect(mocks.filesSearch.mock.calls.at(-1)?.[0]).toMatchObject({
        kinds: ["video"],
        folder: { path: "Movie", recursive: true },
      }),
    );
  });

  it("swaps the list for the graph, off the folder view, and back", async () => {
    renderWithProviders(<AppRoutes />);
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "Show by folder" })
          .getAttribute("aria-pressed"),
      ).toBe("true"),
    );

    fireEvent.click(screen.getByRole("button", { name: "Graph view" }));
    await screen.findByTestId("graph-view");
    expect(screen.queryByTestId("folder-card")).toBeNull();
    expect(graphView.props?.scope).toBe(WS_ID);
    expect(localStorage.getItem(VIEW_KEY)).toBe("graph");
    const disabled = screen.getByRole("button", { name: "Show by folder" });
    expect((disabled as HTMLButtonElement).disabled).toBe(true);
    expect(disabled.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(screen.getByRole("button", { name: "Grid view" }));
    await waitFor(() => expect(screen.queryByTestId("graph-view")).toBeNull());
    // The stored choice waited for the list views.
    expect(localStorage.getItem(BY_FOLDER_KEY)).toBe("true");
    expect(
      screen
        .getByRole("button", { name: "Show by folder" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });
});

describe("Home timeline view", () => {
  afterEach(() => {
    localStorage.removeItem(VIEW_KEY);
    localStorage.removeItem(BY_FOLDER_KEY);
    localStorage.removeItem(TIMELINE_AXIS_KEY);
  });

  beforeEach(() => {
    localStorage.setItem(VIEW_KEY, "grid");
    mocks.appStatus.mockResolvedValue(defaultAppStatus);
    mocks.workspacesList.mockResolvedValue(defaultWorkspacesList);
    mocks.filesSearch.mockReset();
    mocks.filesSearch.mockResolvedValue({
      items: [sampleFileRow],
      nextCursor: null,
    });
    mocks.timelineCounts.mockReset();
    mocks.timelineCounts.mockResolvedValue({
      days: [{ day: "2026-10-15", count: 1 }],
      undated: 0,
    });
    mocks.foldersList.mockResolvedValue({
      path: "",
      folders: [],
      fileCount: 1,
    });
    mocks.workspaceStats.mockResolvedValue({ fileCount: 1, lastScanAt: null });
  });

  it("reads the list by the axis, newest first, without touching the filter's sort", async () => {
    renderWithProviders(<AppRoutes />);
    await screen.findByText("sample.mp4");
    fireEvent.click(screen.getByRole("button", { name: "Timeline view" }));
    await screen.findAllByText("October 15, 2026");
    expect(localStorage.getItem(VIEW_KEY)).toBe("timeline");
    // The birth time by default.
    await waitFor(() =>
      expect(mocks.filesSearch.mock.calls.at(-1)?.[0]).toMatchObject({
        sort: "btime",
        sortDir: "desc",
      }),
    );
    expect(mocks.timelineCounts.mock.calls.at(-1)?.[0]).toMatchObject({
      axis: "btime",
    });
    // The days are counted without the paging and the sort.
    expect(
      (mocks.timelineCounts.mock.calls.at(-1)?.[0] as { query: unknown }).query,
    ).not.toHaveProperty("sort");
    // Offered in this order.
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(
      expect.arrayContaining(["Created", "Added", "Captured"]),
    );
    const axes = screen
      .getAllByRole("radio")
      .map((r) => r.textContent)
      .filter((n) => ["Created", "Added", "Captured"].includes(n ?? ""));
    expect(axes).toEqual(["Created", "Added", "Captured"]);

    // Back on the grid the list is read in the filter's own order again.
    fireEvent.click(screen.getByRole("button", { name: "Grid view" }));
    await waitFor(() =>
      expect(screen.queryByText("October 15, 2026")).toBeNull(),
    );
    await waitFor(() =>
      expect(mocks.filesSearch.mock.calls.at(-1)?.[0]).not.toHaveProperty(
        "sort",
      ),
    );
  });

  it("remembers the axis and reads the list by it", async () => {
    localStorage.setItem(VIEW_KEY, "timeline");
    localStorage.setItem(TIMELINE_AXIS_KEY, "captured");
    renderWithProviders(<AppRoutes />);
    await screen.findAllByText("October 15, 2026");
    expect(
      screen
        .getByRole("radio", { name: "Captured" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    await waitFor(() =>
      expect(mocks.filesSearch.mock.calls.at(-1)?.[0]).toMatchObject({
        sort: "captured",
        sortDir: "desc",
      }),
    );

    fireEvent.click(screen.getByRole("radio", { name: "Added" }));
    expect(localStorage.getItem(TIMELINE_AXIS_KEY)).toBe("added");
    await waitFor(() =>
      expect(mocks.timelineCounts.mock.calls.at(-1)?.[0]).toMatchObject({
        axis: "added",
      }),
    );
  });

  it("has no folder form, and keeps the stored option for the grid", async () => {
    localStorage.setItem(BY_FOLDER_KEY, "true");
    renderWithProviders(<AppRoutes />);
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "Show by folder" })
          .getAttribute("aria-pressed"),
      ).toBe("true"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Timeline view" }));
    await screen.findAllByText("October 15, 2026");
    const disabled = screen.getByRole("button", { name: "Show by folder" });
    expect((disabled as HTMLButtonElement).disabled).toBe(true);
    expect(disabled.getAttribute("title")).toBe(
      "The folder view is not available in the timeline view",
    );
    // The list is the whole workspace, not a folder.
    expect(mocks.filesSearch.mock.calls.at(-1)?.[0]).not.toHaveProperty(
      "folder",
    );
    fireEvent.click(screen.getByRole("button", { name: "Grid view" }));
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "Show by folder" })
          .getAttribute("aria-pressed"),
      ).toBe("true"),
    );
    expect(localStorage.getItem(BY_FOLDER_KEY)).toBe("true");
  });

  it("gathers the files without a date at the end", async () => {
    localStorage.setItem(VIEW_KEY, "timeline");
    localStorage.setItem(TIMELINE_AXIS_KEY, "captured");
    mocks.timelineCounts.mockResolvedValue({
      days: [{ day: "2026-10-15", count: 1 }],
      undated: 2,
    });
    mocks.filesSearch.mockResolvedValue({
      items: [
        { ...sampleFileRow, capturedAt: 1_790_000_000 },
        { ...sampleFileRow, id: 2, relPath: "b.mp4" },
        { ...sampleFileRow, id: 3, relPath: "c.mp4" },
      ],
      nextCursor: null,
    });
    renderWithProviders(<AppRoutes />);
    await screen.findAllByText("October 15, 2026");
    const headers = document.querySelectorAll('[data-slot="timeline-header"]');
    expect([...headers].map((h) => h.textContent)).toEqual([
      "October 15, 20261 file",
      "No date2 files",
    ]);
    // The rail names the tail like a year.
    expect(
      [...document.querySelectorAll("[data-year]")].map((e) => e.textContent),
    ).toEqual(["2026", "No date"]);
  });
});

describe("Home heatmap", () => {
  // A day the heatmap always shows, whatever today is.
  const date = addDays(new Date(), -1);
  const yesterday = formatDay(date);
  const [start, end] = daySeconds(date);
  const shown = formatDate(date, "en");

  /** The most recent files_search query the component issued. */
  function lastQuery(): Record<string, unknown> {
    const calls = mocks.filesSearch.mock.calls;
    return calls[calls.length - 1][0] as Record<string, unknown>;
  }

  function cell(day: string): HTMLElement {
    const el = document.querySelector<HTMLElement>(`[data-day="${day}"]`);
    if (!el) throw new Error(`no cell for ${day}`);
    return el;
  }

  const chips = () => [
    ...document.querySelectorAll<HTMLElement>('[data-slot="filter-chip"]'),
  ];
  const chipLabels = () => chips().map((c) => c.textContent);

  afterEach(() => {
    localStorage.removeItem(VIEW_KEY);
    localStorage.removeItem(BY_FOLDER_KEY);
    localStorage.removeItem(HEATMAP_METRIC_KEY);
    localStorage.removeItem(HEATMAP_OPEN_KEY);
  });

  beforeEach(() => {
    graphView.props = null;
    localStorage.setItem(VIEW_KEY, "grid");
    localStorage.setItem(HEATMAP_OPEN_KEY, "true");
    mocks.appStatus.mockResolvedValue(defaultAppStatus);
    mocks.workspacesList.mockResolvedValue(defaultWorkspacesList);
    mocks.filesSearch.mockReset();
    mocks.filesSearch.mockResolvedValue({
      items: [sampleFileRow],
      nextCursor: null,
    });
    mocks.activityDays.mockReset();
    mocks.activityDays.mockResolvedValue({
      days: [{ date: yesterday, count: 3 }],
    });
    mocks.foldersList.mockReset();
    mocks.foldersList.mockResolvedValue({
      path: "",
      folders: [],
      fileCount: 1,
    });
    mocks.workspaceStats.mockResolvedValue({ fileCount: 1, lastScanAt: null });
  });

  /** Every query the heatmap counted over, as sent. */
  const counted = () =>
    mocks.activityDays.mock.calls.map(
      ([input]) => input as { metric: string; query: Record<string, unknown> },
    );

  it("is a panel shown on demand, remembered apart from the view", async () => {
    localStorage.removeItem(HEATMAP_OPEN_KEY);
    renderWithProviders(<AppRoutes />);
    await waitFor(() => expect(screen.getByText("sample.mp4")).toBeTruthy());
    expect(document.querySelector("[data-day]")).toBeNull();
    expect(mocks.activityDays).not.toHaveBeenCalled();

    const toggle = screen.getByRole("button", { name: "Contribution graph" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    // With the conditions, right after the favorites button: it sets one.
    expect(toggle.previousElementSibling?.getAttribute("aria-label")).toBe(
      "Show favorites only",
    );
    fireEvent.click(toggle);
    await waitFor(() => expect(cell(yesterday).dataset.level).toBe("4"));
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(localStorage.getItem(HEATMAP_OPEN_KEY)).toBe("true");
    // The view is the one it was, with its files under the panel.
    expect(localStorage.getItem(VIEW_KEY)).toBe("grid");
    expect(screen.getByText("sample.mp4")).toBeTruthy();

    fireEvent.click(toggle);
    await waitFor(() =>
      expect(document.querySelector("[data-day]")).toBeNull(),
    );
    expect(localStorage.getItem(HEATMAP_OPEN_KEY)).toBe("false");
  });

  it("picks a day as the filter's date range for the metric, and lets it go", async () => {
    renderWithProviders(<AppRoutes />);
    await waitFor(() => expect(cell(yesterday).dataset.level).toBe("4"));
    await waitFor(() => expect(screen.getByText("sample.mp4")).toBeTruthy());
    expect(lastQuery().playedFrom).toBeUndefined();
    expect(getListCounts()).toMatchObject({ files: null });
    expect(chipLabels()).toEqual([]);

    fireEvent.click(cell(yesterday));
    await waitFor(() =>
      expect(lastQuery()).toMatchObject({ playedFrom: start, playedTo: end }),
    );
    // The same condition the filter bar offers: one chip, and the panel's
    // inputs hold the day.
    expect(chipLabels()).toEqual([`Played date: ${shown}`]);
    fireEvent.click(
      document.querySelector('[data-slot="more-filters-trigger"]')!,
    );
    expect(
      screen.getByLabelText<HTMLInputElement>("Played date: From").value,
    ).toBe(yesterday);
    expect(
      screen.getByLabelText<HTMLInputElement>("Played date: To").value,
    ).toBe(yesterday);
    // The status bar counts the day's files, not the whole workspace.
    await waitFor(() => expect(getListCounts()).toMatchObject({ files: 1 }));
    // The heatmap counts without its own range: every day keeps its count.
    for (const { query } of counted()) expect(query).toEqual({});

    fireEvent.click(cell(yesterday));
    await waitFor(() => expect(lastQuery().playedFrom).toBeUndefined());
    expect(lastQuery().playedTo).toBeUndefined();
    expect(chipLabels()).toEqual([]);
  });

  it("picks the days dragged across as one range", async () => {
    const before = addDays(date, -2);
    renderWithProviders(<AppRoutes />);
    await waitFor(() => expect(cell(yesterday).dataset.level).toBe("4"));

    fireEvent.pointerDown(cell(formatDay(before)), { button: 0, pointerId: 1 });
    fireEvent.pointerOver(cell(yesterday), { pointerId: 1 });
    fireEvent.pointerUp(window);
    await waitFor(() =>
      expect(lastQuery()).toMatchObject({
        playedFrom: daySeconds(before)[0],
        playedTo: end,
      }),
    );
    expect(chipLabels()).toEqual([
      `Played date: ${formatDate(before, "en")}–${shown}`,
    ]);
    for (const day of [
      formatDay(before),
      formatDay(addDays(date, -1)),
      yesterday,
    ])
      expect(cell(day).getAttribute("aria-pressed")).toBe("true");
  });

  it("marks the day set from the filter bar, and follows its chip", async () => {
    renderWithProviders(<AppRoutes />);
    await waitFor(() => expect(cell(yesterday).dataset.level).toBe("4"));
    fireEvent.click(
      document.querySelector('[data-slot="more-filters-trigger"]')!,
    );
    fireEvent.change(screen.getByLabelText("Played date: From"), {
      target: { value: yesterday },
    });
    fireEvent.change(screen.getByLabelText("Played date: To"), {
      target: { value: yesterday },
    });
    await waitFor(() =>
      expect(cell(yesterday).getAttribute("aria-pressed")).toBe("true"),
    );

    // Another condition keeps the day; the heatmap counts with it.
    applyTagFilter(["tag:beach"]);
    await waitFor(() => expect(lastQuery().q).toBe("tag:beach"));
    expect(lastQuery()).toMatchObject({ playedFrom: start });
    await waitFor(() =>
      expect(
        counted().some(
          ({ query }) =>
            JSON.stringify(query) === JSON.stringify({ q: "tag:beach" }),
        ),
      ).toBe(true),
    );

    const chip = chips().find((c) => c.textContent?.startsWith("Played date"))!;
    fireEvent.click(within(chip).getByRole("button"));
    await waitFor(() => expect(lastQuery().playedFrom).toBeUndefined());
    expect(lastQuery().q).toBe("tag:beach");
    expect(cell(yesterday).getAttribute("aria-pressed")).toBe("false");
  });

  it("keeps the range when the metric changes, as a condition of the new counts", async () => {
    renderWithProviders(<AppRoutes />);
    await waitFor(() => expect(cell(yesterday).dataset.level).toBe("4"));
    fireEvent.click(cell(yesterday));
    await waitFor(() => expect(lastQuery().playedFrom).toBe(start));

    fireEvent.click(screen.getByRole("radio", { name: "Added" }));
    // The played day stays in the filter, named by its chip, and narrows
    // what the added counts cover; no cell is marked for it now.
    await waitFor(() =>
      expect(
        counted().some(
          ({ metric, query }) =>
            metric === "added" && query.playedFrom === start,
        ),
      ).toBe(true),
    );
    expect(lastQuery().playedFrom).toBe(start);
    expect(localStorage.getItem(HEATMAP_METRIC_KEY)).toBe("added");
    expect(cell(yesterday).getAttribute("aria-pressed")).toBe("false");

    // A day picked now is the new metric's range, beside the other.
    fireEvent.click(cell(yesterday));
    await waitFor(() =>
      expect(lastQuery()).toMatchObject({
        playedFrom: start,
        addedFrom: start,
        addedTo: end,
      }),
    );
    expect(chipLabels().sort()).toEqual([
      `Added date: ${shown}`,
      `Played date: ${shown}`,
    ]);
  });

  it("stays over the list and the graph, narrowing each", async () => {
    renderWithProviders(<AppRoutes />);
    await waitFor(() => expect(cell(yesterday).dataset.level).toBe("4"));
    fireEvent.click(cell(yesterday));
    await waitFor(() => expect(lastQuery().playedFrom).toBe(start));

    fireEvent.click(screen.getByRole("button", { name: "List view" }));
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "List view" })
          .getAttribute("aria-pressed"),
      ).toBe("true"),
    );
    expect(cell(yesterday).getAttribute("aria-pressed")).toBe("true");
    expect(lastQuery().playedFrom).toBe(start);

    fireEvent.click(screen.getByRole("button", { name: "Graph view" }));
    await screen.findByTestId("graph-view");
    expect(cell(yesterday).getAttribute("aria-pressed")).toBe("true");
    expect(graphView.props?.query).toMatchObject({
      playedFrom: start,
      playedTo: end,
    });
  });

  it("counts within the folder shown, and everything below it", async () => {
    localStorage.setItem(BY_FOLDER_KEY, "true");
    renderWithProviders(<AppRoutes />);
    await waitFor(() => expect(cell(yesterday).dataset.level).toBe("4"));
    // The folder option and the panel go together.
    expect(
      screen
        .getByRole("button", { name: "Show by folder" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(counted().at(-1)?.query).toEqual({
      folder: { path: "", recursive: true },
    });

    // A day turns the folder's own files into a search of its subtree: the
    // scope the counts were taken over.
    fireEvent.click(cell(yesterday));
    await waitFor(() =>
      expect(lastQuery()).toMatchObject({
        playedFrom: start,
        folder: { path: "", recursive: true },
      }),
    );
  });

  it("is toggled from the command menu too", async () => {
    localStorage.removeItem(HEATMAP_OPEN_KEY);
    // cmdk scrolls the highlighted option into view; jsdom has no layout.
    if (!("scrollIntoView" in Element.prototype)) {
      Object.defineProperty(Element.prototype, "scrollIntoView", {
        configurable: true,
        value: () => {},
      });
    }
    renderWithProviders(<AppRoutes />);
    await screen.findByText("sample.mp4");

    const run = async (name: string) => {
      fireEvent.keyDown(window, { key: "k", code: "KeyK", ctrlKey: true });
      fireEvent.click(await screen.findByRole("option", { name }));
    };

    await run("Contribution graph");
    await waitFor(() => expect(cell(yesterday).dataset.level).toBe("4"));

    // Now shown, the same command is named for undoing it.
    await run("Hide contribution graph");
    await waitFor(() =>
      expect(document.querySelector("[data-day]")).toBeNull(),
    );
    expect(localStorage.getItem(HEATMAP_OPEN_KEY)).toBe("false");
  });
});

describe("Home on a host's collection", () => {
  const PEER = "123e4567-e89b-12d3-a456-426614174000";
  const LATER = `remote:${PEER}:collection:watch-later`;
  const remoteStatus = (workspaceId: string, workspace: string) => ({
    ...defaultAppStatus,
    workspaceId,
    remote: {
      peerId: PEER,
      host: "study-pc",
      workspace,
      status: "online" as const,
      shared: true,
    },
  });
  // Rows of a host's collection carry the host workspace's remote ID.
  const remoteRow = { ...sampleFileRow, workspaceId: `remote:${PEER}:abc123` };
  // Picked once the view is open, as a user would: a saved search in manual
  // order is the one way to set the sort without the select's popup.
  const pickManual = async () => {
    await screen.findByText("sample.mp4");
    fireEvent.pointerDown(
      screen.getByRole("button", { name: "Smart collections" }),
      { button: 0, ctrlKey: false },
    );
    fireEvent.click(await screen.findByRole("menuitem", { name: /^By hand/ }));
    await waitFor(() => expect(lastSearch()).toMatchObject({ sort: "manual" }));
    // Let the effect that clears a manual sort outside a collection run.
    await act(async () => {});
  };
  const lastSearch = () => {
    const calls = mocks.filesSearch.mock.calls;
    return calls[calls.length - 1][0] as Record<string, unknown>;
  };

  afterEach(() => localStorage.removeItem(VIEW_KEY));

  beforeEach(() => {
    localStorage.setItem(VIEW_KEY, "grid");
    smart.collections = [
      {
        id: "1",
        name: "By hand",
        query: { sort: "manual" },
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    mocks.appStatus.mockResolvedValue(remoteStatus(LATER, "Watch Later"));
    mocks.workspacesList.mockResolvedValue(defaultWorkspacesList);
    mocks.filesSearch.mockReset();
    mocks.filesSearch.mockResolvedValue({
      items: [remoteRow],
      nextCursor: null,
    });
    mocks.scanUnreadableWorkspaces.mockResolvedValue([]);
    mocks.workspaceStats.mockResolvedValue({ fileCount: 1, lastScanAt: null });
  });

  it("offers manual order and keeps it selected", async () => {
    renderWithProviders(<AppRoutes />);
    await pickManual();
    expect(lastSearch()).toMatchObject({ sort: "manual" });
    fireEvent.click(screen.getByRole("button", { name: /More conditions/ }));
    expect((await screen.findByRole("combobox")).textContent).toContain(
      "Manual order",
    );
  });

  it("drops manual order on a host's workspace, as on a local one", async () => {
    mocks.appStatus.mockResolvedValue(
      remoteStatus(`remote:${PEER}:abc123`, "Movies"),
    );
    renderWithProviders(<AppRoutes />);
    await screen.findByText("sample.mp4");
    fireEvent.pointerDown(
      screen.getByRole("button", { name: "Smart collections" }),
      { button: 0, ctrlKey: false },
    );
    fireEvent.click(await screen.findByRole("menuitem", { name: /^By hand/ }));
    await waitFor(() => expect(lastSearch().sort).toBeUndefined());
    expect(
      mocks.filesSearch.mock.calls.some(
        ([q]) => (q as { sort?: string }).sort === "manual",
      ),
    ).toBe(true);
  });

  it("names Watch Later in the UI's language in the search box", async () => {
    // A name the host would never store, so only the translation can show.
    mocks.appStatus.mockResolvedValue(remoteStatus(LATER, "stored name"));
    renderWithProviders(<AppRoutes />);
    expect(
      await screen.findByText("Search Watch Later on study-pc"),
    ).toBeTruthy();
  });

  it("shows Watch Later's empty state when the host's is empty", async () => {
    mocks.filesSearch.mockResolvedValue({ items: [], nextCursor: null });
    renderWithProviders(<AppRoutes />);
    expect(await screen.findByText("Watch Later is empty.")).toBeTruthy();
  });

  it("offers no drag to reorder and no collection edits", async () => {
    renderWithProviders(<AppRoutes />);
    await pickManual();
    expect(lastSearch()).toMatchObject({ sort: "manual" });
    // A new sort starts the list from loading, and the rows arrive only once
    // the search has answered: that the search was asked does not mean they
    // are on screen yet (#334).
    const name = await screen.findByText("sample.mp4");
    expect(
      document.querySelector('[aria-roledescription="sortable"]'),
    ).toBeNull();
    fireEvent.contextMenu(name);
    expect(
      await screen.findByRole("menuitem", { name: "Download" }),
    ).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /Collections/ })).toBeNull();
  });
});

// The app's shell while Home is the active workspace: what it shows, what it
// leaves alone, and the ways out.
import {
  beforeAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { Route, Routes } from "react-router";
import "@/test/mockVirtualizer";
import { useMediaNav } from "@/components/MediaNavContext";
import { smartCollectionsQuery } from "@/hooks/useSmartCollections";
import { useMutationErrorNotifier } from "@/hooks/useMutationErrorNotifier";
import type { FileRow, SearchQuery } from "@/ipc/types";
import {
  applyTagFilter,
  openCommandMenu,
  openHelp,
  searchLibrary,
} from "@/lib/ui-events";
import Home from "@/routes/Home";
import { LIST_MAIN_ID, VIEW_KEY } from "@/routes/Home/utils";
import {
  defaultAppStatus,
  defaultWorkspacesList,
  sampleFileRow,
  WS_ID,
} from "@/test/fixtures";
import {
  createTestQueryClient,
  renderWithProviders,
} from "@/test/renderWithProviders";
import { ALL_ID, HOME_ID } from "@shared/workspaceIds";
import { TourProvider } from "@/tour/TourProvider";

const mocks = vi.hoisted(() => ({
  appStatus: vi.fn(),
  workspacesList: vi.fn(),
  filesSearch: vi.fn<(q: SearchQuery) => Promise<unknown>>(),
  filesRandom: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  workspaceSwitch: vi.fn<(id: string) => Promise<unknown>>(),
  fileSetFavorite: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  smartCollectionsList: vi.fn<() => Promise<unknown>>(),
  scanStart: vi.fn<() => Promise<unknown>>(),
  scanUnreadableWorkspaces: vi.fn<() => Promise<string[]>>(),
  homeLayoutGet: () => Promise.resolve(null),
}));
const scanDone = vi.hoisted(() => ({
  handlers: new Set<(done: unknown) => void>(),
}));
const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    error: toastError,
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  }),
}));
vi.mock("@/ipc/client", () => ({
  api: {
    ...mocks,
    tagsListAll: () => Promise.resolve({ tags: [], truncated: false }),
    extListAll: () => Promise.resolve({ extensions: [] }),
    activityDays: () => Promise.resolve({ days: [] }),
  },
  events: {
    onThumbDone: () => () => {},
    onScanDone: (cb: (done: unknown) => void) => {
      scanDone.handlers.add(cb);
      return () => scanDone.handlers.delete(cb);
    },
    onScanProgress: () => () => {},
    onWorkspaceChanged: () => () => {},
  },
  ALL_ID: "__all__",
  COLLECTION_ID_PREFIX: "collection:",
  collectionTarget: (id: string) => `collection:${id}`,
}));

const rows = (...ids: number[]): FileRow[] =>
  ids.map((id) => ({
    ...sampleFileRow,
    id,
    relPath: `file-${id}.mp4`,
    lastAccessedAt: 1_700_000_000,
  }));
let active = HOME_ID;
let opened = [31, 32, 33];

/** The detail, as far as this is about it: its place in the order. */
function NavProbe() {
  const nav = useMediaNav();
  return (
    <output data-testid="nav">{nav?.items.map((f) => f.id).join(",")}</output>
  );
}
function AppRoutes() {
  useMutationErrorNotifier();
  return (
    <Routes>
      <Route path="/" element={<Home />}>
        <Route path="file/:id" element={<NavProbe />} />
      </Route>
    </Routes>
  );
}

async function setup({ home = true } = {}) {
  const queryClient = createTestQueryClient();
  await queryClient.prefetchQuery({ ...smartCollectionsQuery, retry: false });
  renderWithProviders(<AppRoutes />, { queryClient });
  if (home) await card(31);
  return queryClient;
}
const card = (id: number) =>
  screen.findByRole("link", { name: `file-${id}.mp4` });
/** The list is on screen (its cards have two links each). */
const listShown = () => screen.findAllByRole("link", { name: "file-90.mp4" });
/** The searches of the list, which Home's modules do not run. */
const listSearches = () =>
  mocks.filesSearch.mock.calls
    .map(([q]) => q)
    .filter((q) => q.limit !== 60)
    .map((q) => {
      const conditions = { ...q };
      delete conditions.cursor;
      delete conditions.limit;
      return conditions;
    });
const seeAll = (name: string) =>
  within(screen.getByRole("region", { name })).getByRole("button", {
    name: "See all",
  });
const typeSearch = (text: string) =>
  fireEvent.change(screen.getByRole("combobox"), { target: { value: text } });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem("meguri.lang", "en");
  active = HOME_ID;
  opened = [31, 32, 33];
  mocks.appStatus.mockImplementation(() =>
    Promise.resolve({ ...defaultAppStatus, workspaceId: active }),
  );
  mocks.workspacesList.mockImplementation(() =>
    Promise.resolve({
      ...defaultWorkspacesList,
      workspaces: [
        { id: HOME_ID, path: "", label: "Home", active: false },
        ...defaultWorkspacesList.workspaces,
      ].map((w) => ({ ...w, active: w.id === active })),
    }),
  );
  mocks.workspaceSwitch.mockImplementation((id) => {
    active = id;
    return Promise.resolve();
  });
  mocks.filesSearch.mockImplementation((q) =>
    Promise.resolve({
      items: rows(
        ...(q.limit !== 60
          ? [90]
          : q.inProgress
            ? [11, 12]
            : q.favorite
              ? [21, 22]
              : opened),
      ),
      nextCursor: null,
    }),
  );
  mocks.filesRandom.mockResolvedValue(rows(1, 2));
  mocks.fileSetFavorite.mockResolvedValue(undefined);
  mocks.scanStart.mockResolvedValue("job");
  mocks.scanUnreadableWorkspaces.mockResolvedValue([]);
  mocks.smartCollectionsList.mockResolvedValue({
    collections: [],
    defaultId: null,
    needsImport: false,
  });
});
afterEach(() => localStorage.clear());

const endScan = (inserted: number) =>
  act(() => {
    for (const fire of scanDone.handlers)
      fire({ jobId: "j", workspaceId: WS_ID, stats: { inserted, skipped: 0 } });
  });

const withDefaultSearch = (query: SearchQuery) =>
  mocks.smartCollectionsList.mockResolvedValue({
    collections: [
      { id: "s", name: "Mine", query, workspaceId: null, createdAt: 0 },
    ],
    defaultId: "s",
    needsImport: false,
  });

// The route loads it when it is first shown, which the first test would wait for.
beforeAll(async () => {
  await import("@/home/HomeView");
});

describe("the shell on Home", () => {
  it("shows the modules without the list's controls", async () => {
    await setup();
    expect(screen.getAllByRole("region").length).toBeGreaterThanOrEqual(4);
    expect(document.querySelector('[data-slot="filter-bar"]')).toBeNull();
    expect(screen.queryByRole("button", { name: "Grid view" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Play as playlist" })).toBeNull();
    expect(
      screen
        .getByRole("link", { name: "Discovery" })
        .getAttribute("aria-disabled"),
    ).toBe("false");
    const header = document.querySelector('[data-slot="home-header"]');
    expect(header?.textContent).toContain("Home");
  });

  it("never runs the list's search, a scan's end included", async () => {
    await setup();
    const before = mocks.filesSearch.mock.calls.length;
    endScan(0);
    // The modules are read again; the suggestions stay as drawn.
    await waitFor(() =>
      expect(mocks.filesSearch.mock.calls.length).toBe(before + 3),
    );
    expect(listSearches()).toEqual([]);
    expect(mocks.filesRandom).toHaveBeenCalledTimes(1);
  });

  it("draws suggestions again once a scan has more than the few there were", async () => {
    await setup();
    mocks.filesRandom.mockResolvedValue(rows(1, 2, 3, 4));
    endScan(2);
    expect(await card(4)).toBeTruthy();
    expect(mocks.filesRandom).toHaveBeenCalledTimes(2);
  });

  it("keeps a full draw of suggestions when a scan finds more", async () => {
    mocks.filesRandom.mockResolvedValue(
      rows(...Array.from({ length: 60 }, (_, i) => i + 101)),
    );
    await setup();
    const before = mocks.filesSearch.mock.calls.length;
    endScan(2);
    await waitFor(() =>
      expect(mocks.filesSearch.mock.calls.length).toBe(before + 3),
    );
    expect(mocks.filesRandom).toHaveBeenCalledTimes(1);
  });

  it("tells once about an unreadable folder, however often Home is opened", async () => {
    mocks.scanUnreadableWorkspaces.mockResolvedValue([WS_ID]);
    const qc = await setup();
    for (const id of [WS_ID, HOME_ID]) {
      active = id;
      await act(() => qc.refetchQueries({ queryKey: ["app_status"] }));
      await (id === HOME_ID ? card(31) : listShown());
    }
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it("keeps the default saved search for the first list", async () => {
    withDefaultSearch({ kinds: ["video"] });
    const qc = await setup();
    expect(document.querySelector('[data-slot="filter-chip"]')).toBeNull();
    expect(listSearches()).toEqual([]);
    active = WS_ID;
    await act(() => qc.refetchQueries({ queryKey: ["app_status"] }));
    await listShown();
    expect(listSearches()).toEqual([{ kinds: ["video"] }]);
  });

  it("lays the docked peek over the modules, but beside a list", async () => {
    const qc = await setup();
    const main = () => document.getElementById(LIST_MAIN_ID)!.classList;
    expect(main().contains("absolute")).toBe(true);
    active = WS_ID;
    await act(() => qc.refetchQueries({ queryKey: ["app_status"] }));
    await listShown();
    expect(main().contains("absolute")).toBe(false);
  });
});

describe("leaving Home", () => {
  it("ends arranging it, which the title bar starts", async () => {
    const qc = await setup();
    const pencil = () => screen.queryByRole("button", { name: "Edit Home" });
    const header = document.querySelector('[data-slot="home-header"]');
    expect(header?.contains(pencil())).toBe(true);
    fireEvent.click(pencil()!);
    expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
    for (const id of [WS_ID, HOME_ID]) {
      active = id;
      await act(() => qc.refetchQueries({ queryKey: ["app_status"] }));
      await (id === HOME_ID ? card(31) : listShown());
      expect(pencil() !== null).toBe(id === HOME_ID);
    }
    expect(screen.queryByRole("button", { name: "Done" })).toBeNull();
  });

  it.each(["grid", "timeline", "graph"])(
    "opens All on what a module lists, from the %s view",
    async (view) => {
      localStorage.setItem(VIEW_KEY, view);
      withDefaultSearch({ kinds: ["video"] });
      await setup();
      fireEvent.click(seeAll("Favorites"));
      await listShown();
      expect(mocks.workspaceSwitch.mock.calls).toEqual([[ALL_ID]]);
      expect(listSearches()).toEqual([
        { favorite: true, sort: "addedAt", sortDir: "desc" },
      ]);
      // The timeline and the graph have an order of their own.
      expect(
        screen
          .getByRole("button", { name: "Grid view" })
          .getAttribute("aria-pressed"),
      ).toBe("true");
    },
  );

  it.each([
    ["a tag", () => applyTagFilter(["tag:beach"]), "tag:beach"],
    ["a library search", () => searchLibrary(["yoga"]), "yoga"],
  ])("takes %s to All, and nothing else", async (_name, act_, q) => {
    withDefaultSearch({ kinds: ["video"] });
    await setup();
    act(act_);
    await listShown();
    expect(mocks.workspaceSwitch.mock.calls).toEqual([[ALL_ID]]);
    expect(listSearches()).toEqual([{ q }]);
  });

  it("still adds a tag to a list's conditions", async () => {
    active = WS_ID;
    withDefaultSearch({ kinds: ["video"] });
    await setup({ home: false });
    await listShown();
    act(() => applyTagFilter(["tag:beach"]));
    await waitFor(() =>
      expect(listSearches().at(-1)).toEqual({
        kinds: ["video"],
        q: "tag:beach",
      }),
    );
    expect(mocks.workspaceSwitch).not.toHaveBeenCalled();
  });

  it("stays, says so and keeps the conditions when the switch fails", async () => {
    withDefaultSearch({ kinds: ["video"] });
    const qc = await setup();
    mocks.workspaceSwitch.mockRejectedValueOnce(new Error("no"));
    fireEvent.click(seeAll("Favorites"));
    await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
    await card(31);
    active = WS_ID;
    await act(() => qc.refetchQueries({ queryKey: ["app_status"] }));
    await listShown();
    expect(listSearches()).toEqual([{ kinds: ["video"] }]);
  });
});

describe("the command menu on Home", () => {
  it("searches All", async () => {
    await setup();
    act(() => openCommandMenu());
    typeSearch("yoga");
    fireEvent.click(await screen.findByText(/^Search for/));
    await listShown();
    expect(mocks.workspaceSwitch.mock.calls).toEqual([[ALL_ID]]);
    expect(listSearches()).toEqual([{ q: "yoga" }]);
  });

  it.each([
    ["Other", "ws-other"],
    ["Home", ALL_ID],
  ])("searches %s, switching once", async (name, target) => {
    withDefaultSearch({ kinds: ["video"] });
    await setup();
    act(() => openCommandMenu());
    typeSearch("ws:");
    fireEvent.click(
      await screen.findByRole("option", {
        // The active one says so after its name.
        name: new RegExp(`^${name}`),
      }),
    );
    typeSearch("yoga");
    fireEvent.click(await screen.findByText(`Search for “yoga” in ${name}`));
    await listShown();
    expect(mocks.workspaceSwitch.mock.calls).toEqual([[target]]);
    expect(listSearches()).toEqual([{ q: "yoga" }]);
  });

  it("has no commands for the list's views", async () => {
    await setup();
    act(() => openCommandMenu());
    expect(await screen.findByText("Rebuild index")).toBeTruthy();
    expect(screen.queryByText("Timeline view")).toBeNull();
    expect(screen.queryByText("Contribution graph")).toBeNull();
  });
});

describe("previous and next from Home", () => {
  it("follow the module as it was, whatever happens beside it", async () => {
    await setup();
    const link = await card(32);
    fireEvent.pointerDown(link);
    fireEvent.click(link);
    expect((await screen.findByTestId("nav")).textContent).toBe("31,32,33");
    // The file opened is the newest now.
    opened = [32, 31, 33];
    const favorite = await card(21);
    fireEvent.mouseEnter(favorite.parentElement!);
    const heart = within(favorite.parentElement!).getByRole("button", {
      name: "Add to favorites",
    });
    fireEvent.pointerDown(heart);
    fireEvent.click(heart);
    await waitFor(() => expect(mocks.fileSetFavorite).toHaveBeenCalled());
    expect(screen.getByTestId("nav").textContent).toBe("31,32,33");
  });
});

describe("tours on Home", () => {
  const tours = async ({ home = true } = {}) => {
    localStorage.setItem("meguri.tours", JSON.stringify(["first-launch"]));
    // With the pet away, the tour's bubble is the provider's own.
    localStorage.setItem("meguri.prefs", JSON.stringify({ petVisible: false }));
    active = home ? HOME_ID : WS_ID;
    renderWithProviders(
      <TourProvider>
        <AppRoutes />
      </TourProvider>,
    );
    await (home ? card(31) : listShown());
  };
  const showHelp = () => act(openHelp);
  const row = (id: string) => document.querySelector(`[data-tour-id="${id}"]`);
  const pick = (id: string) => {
    showHelp();
    fireEvent.click(row(id)!);
  };

  it("opens Home for its tour", async () => {
    await tours({ home: false });
    pick("home");
    expect(
      await screen.findByRole("dialog", { name: "When nothing comes to mind" }),
    ).toBeTruthy();
    expect(mocks.workspaceSwitch).toHaveBeenCalledExactlyOnceWith(HOME_ID);
    expect(await card(31)).toBeTruthy();
  });

  it("opens a list for a tour of the list", async () => {
    await tours();
    pick("views");
    expect(
      await screen.findByRole("dialog", { name: "Five views" }),
    ).toBeTruthy();
    expect(mocks.workspaceSwitch).toHaveBeenCalledExactlyOnceWith(ALL_ID);
    expect(await listShown()).toBeTruthy();
  });

  it("stays in the list that is open", async () => {
    await tours({ home: false });
    pick("views");
    expect(
      await screen.findByRole("dialog", { name: "Five views" }),
    ).toBeTruthy();
    expect(mocks.workspaceSwitch).not.toHaveBeenCalled();
  });

  // The modules being arranged have neither the refresh button nor "See all".
  it("ends arranging Home as its tour starts", async () => {
    await tours();
    const pencil = screen.getByRole("button", { name: "Edit Home" });
    fireEvent.click(pencil);
    expect(pencil.getAttribute("aria-pressed")).toBe("true");
    pick("home");
    await screen.findByRole("dialog", { name: "When nothing comes to mind" });
    expect(pencil.getAttribute("aria-pressed")).toBe("false");
    expect(mocks.workspaceSwitch).not.toHaveBeenCalled();
  });

  it("offers no tour of Home once it is turned off", async () => {
    mocks.workspacesList.mockResolvedValue(defaultWorkspacesList);
    await tours({ home: false });
    showHelp();
    expect(row("views")).toBeTruthy();
    expect(row("home")).toBeNull();
  });
});

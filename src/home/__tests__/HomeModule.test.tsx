// A module's controls while Home is being edited.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { WatchLaterMembership } from "@/hooks/useWatchLater";
import type { SearchQuery } from "@/ipc/types";
import { defaultWorkspacesList, sampleFileRow } from "@/test/fixtures";
import {
  createTestQueryClient,
  renderWithProviders,
} from "@/test/renderWithProviders";
import type { HomeModuleSpec } from "../modules";

const mocks = vi.hoisted(() => ({
  filesSearch: vi.fn<(q: SearchQuery) => Promise<unknown>>(),
  workspacesList: vi.fn<() => Promise<unknown>>(),
  scanUnreadableWorkspaces: vi.fn<() => Promise<string[]>>(),
}));
vi.mock("@/ipc/client", () => ({
  api: mocks,
  COLLECTION_ID_PREFIX: "collection:",
}));

const { smartCollectionsQuery } = await import("@/hooks/useSmartCollections");
const { HomeModule } = await import("../HomeModule");

const FAVORITES: HomeModuleSpec = {
  id: "favorites",
  query: "favorites",
  view: "grid",
  x: 0,
  y: 0,
  w: 2,
  h: 1,
};
const saved = (id: string, query: object) => ({
  id,
  name: `Saved ${id}`,
  query,
  createdAt: 0,
  updatedAt: 0,
});

function setup(spec: HomeModuleSpec = FAVORITES, editing = true) {
  const edit = {
    onChange: vi.fn(),
    onArrange: vi.fn(),
    canArrange: vi.fn((how: string) => how !== "up"),
  };
  const onRemove = vi.fn();
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(smartCollectionsQuery.queryKey, {
    collections: [
      saved("plain", { ratingMin: 4 }),
      saved("folder", { folder: { path: "trips", recursive: true } }),
    ],
    defaultId: null,
  });
  renderWithProviders(
    <HomeModule
      spec={spec}
      width={500}
      height={174}
      style={{}}
      mediaBase="http://media"
      active
      watchLater={{} as WatchLaterMembership}
      onSeeAll={vi.fn()}
      onTouch={vi.fn()}
      onRemove={onRemove}
      edit={editing ? edit : undefined}
    />,
    { queryClient },
  );
  return { ...edit, onRemove };
}

const region = (name = "Favorites") => screen.getByRole("region", { name });
const handle = () => document.querySelector('[data-slot="home-module-handle"]');
const body = () => document.querySelector('[data-slot="home-module-body"]')!;
const open = (role: "combobox" | "button", name: string) =>
  fireEvent.pointerDown(screen.getByRole(role, { name }), {
    button: 0,
    ctrlKey: false,
    pointerType: "mouse",
  });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.filesSearch.mockResolvedValue({ items: [], nextCursor: null });
  mocks.workspacesList.mockResolvedValue(defaultWorkspacesList);
  mocks.scanUnreadableWorkspaces.mockResolvedValue([]);
});

describe("a module of Home", () => {
  it("cannot be arranged until Home is edited", () => {
    setup(FAVORITES, false);
    expect(handle()).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(body().hasAttribute("inert")).toBe(false);
    expect(screen.getByRole("button", { name: "See all" })).toBeTruthy();
  });

  // docs/theming.md lists these: a stylesheet can rely on them.
  it("can be told apart, with its parts, by a stylesheet", async () => {
    mocks.filesSearch.mockResolvedValue({
      items: [sampleFileRow],
      nextCursor: null,
    });
    setup(FAVORITES, false);
    const module = '[data-slot="home-module"]';
    await waitFor(() =>
      expect(
        document.querySelector(
          `${module}[data-query="favorites"][data-view="grid"] [data-slot="media-card"]`,
        ),
      ).not.toBeNull(),
    );
    for (const part of [
      "home-module-header",
      "home-module-title",
      "home-card-picture",
      "home-card-caption",
    ])
      expect(
        document.querySelector(`${module} [data-slot="${part}"]`),
        part,
      ).not.toBeNull();
  });

  it("gives its controls for the ones that arrange it", () => {
    setup();
    expect(region().contains(handle())).toBe(true);
    expect(body().hasAttribute("inert")).toBe(true);
    expect(screen.queryByRole("button", { name: "See all" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Favorites" })).toBeTruthy();
  });

  it("changes what it shows, and how", async () => {
    const { onChange } = setup();
    open("combobox", "What to show");
    expect(
      (await screen.findAllByRole("option")).map((o) => o.textContent),
    ).toEqual([
      "Suggestions",
      "Continue watching",
      "Recently opened",
      "Recently added",
      "Favorites",
      "Recently opened music",
      // The one limited to a folder is left out.
      "Saved plain",
    ]);
    fireEvent.click(screen.getByRole("option", { name: "Saved plain" }));
    expect(onChange).toHaveBeenLastCalledWith({ query: "saved:plain" });

    await waitFor(() => expect(screen.queryByRole("option")).toBeNull());
    open("combobox", "How to show it");
    fireEvent.click(await screen.findByRole("option", { name: "Carousel" }));
    expect(onChange).toHaveBeenLastCalledWith({ view: "carousel" });
  });

  it("moves and resizes from a menu", async () => {
    const { onArrange } = setup();
    open("button", "Move or resize Favorites");
    const up = await screen.findByRole("menuitem", { name: "Move up" });
    expect(up.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(screen.getByRole("menuitem", { name: "Wider" }));
    expect(onArrange.mock.calls).toEqual([["wider"]]);
  });

  it("is removed with a button named after it", () => {
    const { onRemove } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Remove Favorites" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });
});

describe("a module whose smart collection was deleted", () => {
  const GONE: HomeModuleSpec = { ...FAVORITES, query: "saved:gone" };

  it("says so, searches for nothing, and offers to remove itself", () => {
    const { onRemove } = setup(GONE, false);
    const module = region("Deleted smart collection");
    expect(
      within(module).getByText("This smart collection is no longer available"),
    ).toBeTruthy();
    expect(mocks.filesSearch).not.toHaveBeenCalled();
    fireEvent.click(
      within(module).getByRole("button", { name: "Remove this module" }),
    );
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it("can be given another query", () => {
    setup(GONE);
    expect(
      screen.getByRole("combobox", { name: "What to show" }).textContent,
    ).toBe("Deleted smart collection");
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { FileRow, SearchQuery, WorkspacesList } from "@/ipc/types";
import { resetShownForTest, shownThisSession } from "@/routes/Discover/utils";
import { defaultWorkspacesList, sampleFileRow, WS_ID } from "@/test/fixtures";
import { renderWithProviders } from "@/test/renderWithProviders";

const mocks = vi.hoisted(() => ({
  filesSearch: vi.fn<(q: SearchQuery) => Promise<unknown>>(),
  filesRandom: vi.fn<(...a: unknown[]) => Promise<FileRow[]>>(),
  workspacesList: vi.fn<() => Promise<WorkspacesList>>(),
  collectionAddFile: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
}));
vi.mock("@/ipc/client", () => ({
  api: mocks,
  COLLECTION_ID_PREFIX: "collection:",
  collectionTarget: (id: string) => `collection:${id}`,
}));

const { default: HomeView } = await import("../HomeView");

const TITLES = [
  "Suggestions",
  "Continue watching",
  "Favorites",
  "Recently opened",
];
const SUGGESTED = [1, 2, 3];
const CONTINUED = [11, 12];
const FAVORITES = [21, 22];
const OPENED = [31, 32];

const rows = (ids: number[]): FileRow[] =>
  ids.map((id) => ({
    ...sampleFileRow,
    id,
    relPath: `file-${id}.mp4`,
    lastAccessedAt: 1_700_000_000,
  }));
const page = (ids: number[]) => ({ items: rows(ids), nextCursor: null });
const answer = (q: SearchQuery) =>
  page(q.inProgress ? CONTINUED : q.favorite ? FAVORITES : OPENED);

let width = 1200;

function setup(props: Partial<Parameters<typeof HomeView>[0]> = {}) {
  const onSeeAll = vi.fn();
  const onTouch = vi.fn();
  renderWithProviders(
    <HomeView
      mediaBase="http://media"
      active
      onSeeAll={onSeeAll}
      onTouch={onTouch}
      {...props}
    />,
  );
  return { onSeeAll, onTouch };
}

const region = (name: string) => screen.getByRole("region", { name });
const link = (id: number) =>
  screen.findByRole("link", { name: `file-${id}.mp4` });
const ready = () => Promise.all([1, 11, 21, 31].map(link));
const focused = () => document.activeElement?.getAttribute("aria-label");
const press = (key: Partial<KeyboardEventInit>) =>
  fireEvent.keyDown(document.activeElement ?? document.body, {
    key: key.code,
    ...key,
  });

beforeEach(() => {
  vi.clearAllMocks();
  resetShownForTest();
  width = 1200;
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
    () => width,
  );
  mocks.filesSearch.mockImplementation((q) => Promise.resolve(answer(q)));
  mocks.filesRandom.mockResolvedValue(rows(SUGGESTED));
  mocks.collectionAddFile.mockResolvedValue(undefined);
  mocks.workspacesList.mockResolvedValue({
    ...defaultWorkspacesList,
    collections: [
      {
        id: "watch-later",
        name: "Watch Later",
        active: false,
        locked: true,
        items: [],
        createdAt: 0,
        updatedAt: 0,
      },
    ],
  });
});
afterEach(() => vi.restoreAllMocks());

describe("Home's modules", () => {
  it("are regions named by their titles, where the layout puts them", async () => {
    setup();
    await ready();
    expect(
      screen
        .getAllByRole("region")
        .filter((r) => r.dataset.slot === "home-module")
        .map((r) => [
          within(r).getByRole("heading").textContent,
          r.style.gridColumn,
          r.style.gridRow,
        ]),
    ).toEqual([
      ["Suggestions", "1 / span 4", "1 / span 2"],
      ["Continue watching", "1 / span 2", "3 / span 1"],
      ["Favorites", "3 / span 2", "3 / span 1"],
      ["Recently opened", "1 / span 4", "4 / span 1"],
    ]);
  });

  it("stack in one column in a narrow window", async () => {
    width = 800;
    setup();
    await ready();
    const modules = TITLES.map(region);
    expect(modules.map((m) => m.style.gridColumn)).toEqual(["", "", "", ""]);
    expect(modules.map((m) => m.style.height)).toEqual([
      "450px",
      "210px",
      "210px",
      "210px",
    ]);
  });

  it("load on their own", async () => {
    mocks.filesSearch.mockImplementation((q) =>
      q.favorite ? new Promise(() => {}) : Promise.resolve(answer(q)),
    );
    setup();
    await Promise.all([1, 11, 31].map(link));
    const loading = document.querySelectorAll(
      '[data-slot="home-module-loading"]',
    );
    expect(loading).toHaveLength(1);
    expect(region("Favorites").contains(loading[0])).toBe(true);
  });

  it("fail on their own, and try again", async () => {
    let failing = true;
    mocks.filesSearch.mockImplementation((q) =>
      q.favorite && failing
        ? Promise.reject(new Error("no"))
        : Promise.resolve(answer(q)),
    );
    setup();
    await Promise.all([1, 11, 31].map(link));
    expect(await screen.findAllByText("Couldn't load this")).toHaveLength(1);
    failing = false;
    fireEvent.click(
      within(region("Favorites")).getByRole("button", { name: "Try again" }),
    );
    await link(21);
    expect(screen.queryByText("Couldn't load this")).toBeNull();
  });

  it("keep their place with nothing in them", async () => {
    mocks.filesSearch.mockResolvedValue(page([]));
    setup();
    await link(1);
    expect(await screen.findAllByText("Nothing here yet")).toHaveLength(3);
    expect(region("Favorites").style.gridRow).toBe("3 / span 1");
  });

  it("lead to all of their files", async () => {
    const { onSeeAll } = setup();
    await ready();
    fireEvent.click(
      within(region("Favorites")).getByRole("button", { name: "See all" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Open in Discovery" }));
    expect(
      onSeeAll.mock.calls.map(([conditions, files]) => [
        conditions as SearchQuery | null,
        (files as FileRow[]).map((f) => f.id),
      ]),
    ).toEqual([
      [{ favorite: true, sort: "addedAt", sortDir: "desc" }, FAVORITES],
      [null, SUGGESTED],
    ]);
  });
});

describe("the suggestions", () => {
  it("are drawn again with a button of their own, past those on show", async () => {
    setup();
    await ready();
    const refresh = screen.getByRole("button", { name: "Refresh suggestions" });
    expect(refresh.title).toBe("Refresh suggestions");
    expect(refresh.textContent).toBe("");
    expect(region("Suggestions").contains(refresh)).toBe(true);
    mocks.filesRandom.mockResolvedValue(rows([4]));
    fireEvent.click(refresh);
    await link(4);
    expect(mocks.filesRandom.mock.calls[1][1]).toEqual(
      SUGGESTED.map((fileId) => ({ workspaceId: WS_ID, fileId })),
    );
    expect(shownThisSession()).toHaveLength(4);
  });
});

describe("Home from the keyboard", () => {
  const tabStops = () =>
    [...document.querySelectorAll('[data-slot="home-card"] a')]
      .filter((a) => a.getAttribute("tabindex") === "0")
      .map((a) => a.getAttribute("aria-label"));

  it("has one tab stop a module", async () => {
    setup();
    await ready();
    expect(tabStops()).toEqual([1, 11, 21, 31].map((n) => `file-${n}.mp4`));
  });

  it("moves between a module's files, stopping at the ends", async () => {
    setup();
    await ready();
    act(() => screen.getByRole("link", { name: "file-1.mp4" }).focus());
    const seen = ["ArrowRight", "ArrowRight", "ArrowRight", "ArrowLeft"].map(
      (code) => {
        press({ code });
        return focused();
      },
    );
    expect(seen).toEqual([2, 3, 3, 2].map((n) => `file-${n}.mp4`));
    expect(tabStops()[0]).toBe("file-2.mp4");
  });

  it("moves between modules, past an empty one", async () => {
    mocks.filesSearch.mockImplementation((q) =>
      Promise.resolve(q.inProgress ? page([]) : answer(q)),
    );
    setup();
    await Promise.all([1, 21, 31].map(link));
    // From nowhere, a key starts at the first file.
    const seen = [
      "ArrowDown",
      "ArrowDown",
      "ArrowDown",
      "ArrowDown",
      "ArrowUp",
    ];
    expect(
      seen.map((code) => {
        press({ code });
        return focused();
      }),
    ).toEqual([1, 21, 31, 31, 21].map((n) => `file-${n}.mp4`));
  });

  it("opens the detail paused with Shift+Enter", async () => {
    setup();
    const card = await link(11);
    act(() => card.focus());
    press({ code: "Enter", shiftKey: true });
    await waitFor(() =>
      expect(window.location.hash).toBe(`#/file/11?ws=${WS_ID}&autoplay=0`),
    );
  });

  it("queues the focused file with W", async () => {
    setup();
    const card = await link(21);
    act(() => card.focus());
    press({ code: "KeyW" });
    await waitFor(() =>
      expect(mocks.collectionAddFile).toHaveBeenCalledWith(
        "watch-later",
        21,
        WS_ID,
      ),
    );
    expect(mocks.collectionAddFile).toHaveBeenCalledTimes(1);
  });

  it("leaves its keys alone while something is in front", async () => {
    setup({ active: false });
    const card = await link(1);
    act(() => card.focus());
    press({ code: "ArrowRight" });
    press({ code: "KeyW" });
    expect(focused()).toBe("file-1.mp4");
    expect(mocks.collectionAddFile).not.toHaveBeenCalled();
  });
});

describe("a card in use", () => {
  it("is reported with its module's files", async () => {
    const { onTouch } = setup();
    await ready();
    fireEvent.pointerDown(screen.getByRole("link", { name: "file-32.mp4" }));
    fireEvent.keyDown(screen.getByRole("link", { name: "file-11.mp4" }), {
      code: "KeyX",
    });
    // Not for the rest of a module.
    fireEvent.pointerDown(screen.getByText("Recently opened"));
    expect(
      onTouch.mock.calls.map(([file, files]) => [
        (file as FileRow).id,
        (files as FileRow[]).map((f) => f.id),
      ]),
    ).toEqual([
      [32, OPENED],
      [11, CONTINUED],
    ]);
  });
});

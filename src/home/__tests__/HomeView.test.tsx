import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type {
  FileRow,
  HomeLayout,
  SearchQuery,
  WorkspacesList,
} from "@/ipc/types";
import { resetShownForTest, shownThisSession } from "@/routes/Discover/utils";
import { defaultWorkspacesList, sampleFileRow, WS_ID } from "@/test/fixtures";
import { renderWithProviders } from "@/test/renderWithProviders";

const mocks = vi.hoisted(() => ({
  filesSearch: vi.fn<(q: SearchQuery) => Promise<unknown>>(),
  filesRandom: vi.fn<(...a: unknown[]) => Promise<FileRow[]>>(),
  workspacesList: vi.fn<() => Promise<WorkspacesList>>(),
  collectionAddFile: vi.fn<(...a: unknown[]) => Promise<unknown>>(),
  homeLayoutGet: vi.fn<() => Promise<HomeLayout | null>>(),
  homeLayoutSet: vi.fn<(layout: HomeLayout | null) => Promise<void>>(),
  scanUnreadableWorkspaces: vi.fn<() => Promise<string[]>>(),
  smartCollectionsList: vi.fn<() => Promise<unknown>>(),
}));
vi.mock("@/ipc/client", () => ({
  api: mocks,
  COLLECTION_ID_PREFIX: "collection:",
  collectionTarget: (id: string) => `collection:${id}`,
}));

const { default: HomeView } = await import("../HomeView");
const { HomeEditButton } = await import("../HomeEditButton");
const { DEFAULT_LAYOUT } = await import("../modules");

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
const observers = new Set<(entries: unknown[]) => void>();
/** The window changes width. */
const resize = (to: number) =>
  act(() => {
    width = to;
    observers.forEach((notify) => notify([]));
  });

type Props = Parameters<typeof HomeView>[0];

/** Home with its button, which the title bar has. */
function Shell(props: Partial<Props> & Pick<Props, "onSeeAll" | "onTouch">) {
  const [editing, setEditing] = useState(false);
  const edit = { editing, onEdit: setEditing };
  return (
    <>
      <HomeEditButton {...edit} />
      <HomeView mediaBase="http://media" active {...edit} {...props} />
    </>
  );
}

function setup(props: Partial<Props> = {}) {
  const onSeeAll = vi.fn();
  const onTouch = vi.fn();
  const { unmount } = renderWithProviders(
    <Shell onSeeAll={onSeeAll} onTouch={onTouch} {...props} />,
  );
  return { onSeeAll, onTouch, unmount };
}

/** Where the grid puts a module, and how large. */
const place = (module: HTMLElement) => {
  const { transform, width, height } =
    module.closest<HTMLElement>(".react-grid-item")!.style;
  const [x, y] = transform.match(/-?[\d.]+(?=px)/g)!;
  return `${x},${y} ${parseFloat(width)}x${parseFloat(height)}`;
};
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
  observers.clear();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly notify: (entries: unknown[]) => void) {
        observers.add(notify);
      }
      observe() {}
      unobserve() {}
      disconnect() {
        observers.delete(this.notify);
      }
    },
  );
  mocks.homeLayoutGet.mockResolvedValue(null);
  mocks.homeLayoutSet.mockResolvedValue(undefined);
  mocks.scanUnreadableWorkspaces.mockResolvedValue([]);
  mocks.smartCollectionsList.mockResolvedValue({
    collections: [],
    defaultId: null,
    needsImport: false,
  });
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
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Home's modules", () => {
  it("are regions named by their titles, where the layout puts them", async () => {
    setup();
    await ready();
    expect(
      screen
        .getAllByRole("region")
        .filter((r) => r.dataset.slot === "home-module")
        .map((r) => [within(r).getByRole("heading").textContent, place(r)]),
    ).toEqual([
      ["Suggestions", "0,0 1200x484"],
      ["Continue watching", "0,500 592x234"],
      ["Favorites", "608,500 592x234"],
      ["Recently opened", "0,750 1200x234"],
    ]);
  });

  it("stack in one column in a narrow window", async () => {
    width = 800;
    setup();
    await ready();
    const modules = TITLES.map(region);
    expect(document.querySelector(".react-grid-item")).toBeNull();
    expect(modules.map((m) => m.style.height)).toEqual([
      "484px",
      "234px",
      "234px",
      "234px",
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
    expect(place(region("Favorites"))).toBe("608,500 592x234");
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
    [...document.querySelectorAll('[data-slot="media-card"] a')]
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

describe("a list on Home", () => {
  it.each(["list", "list-medium", "list-large"] as const)(
    "goes through a %s with up and down, then leaves it for the next module",
    async (view) => {
      mocks.homeLayoutGet.mockResolvedValue([
        { ...DEFAULT_LAYOUT[3], view, w: 1, h: 2, y: 0 },
        { ...DEFAULT_LAYOUT[2], y: 2 },
      ]);
      setup();
      const rows = await waitFor(() => {
        const links = document.querySelectorAll<HTMLElement>(
          '[data-slot="media-row"] > a',
        );
        expect(links.length).toBeGreaterThan(1);
        return [...links];
      });
      const favorite = await link(21);
      act(() => rows[0].focus());
      for (const row of rows.slice(1)) {
        press({ code: "ArrowDown" });
        expect(document.activeElement).toBe(row);
      }
      press({ code: "ArrowUp" });
      expect(document.activeElement).toBe(rows[rows.length - 2]);
      press({ code: "ArrowDown" });
      press({ code: "ArrowDown" });
      expect(document.activeElement).toBe(favorite);
      // Back up to the row it left from, not to the top.
      press({ code: "ArrowUp" });
      expect(document.activeElement).toBe(rows[rows.length - 1]);
    },
  );
});

describe("editing Home", () => {
  const button = (name: string) => screen.getByRole("button", { name });
  const edit = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Edit Home" }));
  };
  const pickers = () => screen.queryAllByRole("combobox").length;
  const add = async (title: string) => {
    fireEvent.pointerDown(button("Add"), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole("menuitem", { name: title }));
  };
  const saved = () => mocks.homeLayoutSet.mock.calls.map(([layout]) => layout);
  const [suggestions, continued, favorites, opened] = DEFAULT_LAYOUT;

  it("starts and ends with its buttons", async () => {
    setup();
    await ready();
    const handles = () =>
      document.querySelectorAll('[data-slot="home-resize-handle"]').length;
    expect(pickers()).toBe(0);
    expect(handles()).toBe(0);
    await edit();
    expect(pickers()).toBe(8);
    expect(handles()).toBe(12);
    expect(button("Edit Home").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("Done"));
    expect(pickers()).toBe(0);
    await edit();
    expect(pickers()).toBe(8);
    await edit();
    expect(pickers()).toBe(0);
    expect(saved()).toEqual([]);
  });

  it("adds a module in the first free place", async () => {
    setup();
    await edit();
    await add("Recently added");
    await screen.findByRole("region", { name: "Recently added" });
    expect(saved()).toEqual([
      [
        ...DEFAULT_LAYOUT,
        {
          id: expect.any(String) as string,
          query: "added",
          view: "grid",
          x: 0,
          y: 4,
          w: 1,
          h: 1,
        },
      ],
    ]);
  });

  it("removes modules, keeping the focus at hand", async () => {
    mocks.homeLayoutGet.mockResolvedValue([favorites, opened]);
    setup();
    await edit();
    fireEvent.click(button("Remove Favorites"));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        button("Move or resize Recently opened"),
      ),
    );
    expect(saved()).toEqual([[{ ...opened, y: 0 }]]);
    fireEvent.click(button("Remove Recently opened"));
    await waitFor(() => expect(document.activeElement).toBe(button("Add")));
    expect(saved()[1]).toEqual([]);
  });

  it("moves a module from its menu", async () => {
    setup();
    await edit();
    fireEvent.pointerDown(button("Move or resize Suggestions"), {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Narrower" }));
    await waitFor(() =>
      expect(place(region("Suggestions"))).toBe("0,0 896x484"),
    );
    expect(saved()).toEqual([
      [{ ...suggestions, w: 3 }, continued, favorites, opened],
    ]);
  });

  it("puts the default back once it is confirmed", async () => {
    mocks.homeLayoutGet.mockResolvedValue([{ ...opened, y: 0 }]);
    setup();
    await edit();
    fireEvent.click(button("Reset to default"));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(saved()).toEqual([]);
    fireEvent.click(button("Reset to default"));
    fireEvent.click(await screen.findByRole("button", { name: "Reset" }));
    await screen.findByRole("region", { name: "Suggestions" });
    expect(saved()).toEqual([null]);
  });

  it("waits for a window wide enough, and saves nothing meanwhile", async () => {
    setup();
    await ready();
    await edit();
    resize(800);
    expect(pickers()).toBe(0);
    expect(screen.getByText("Widen the window to arrange Home.")).toBeTruthy();
    resize(1200);
    expect(pickers()).toBe(8);
    expect(saved()).toEqual([]);
  });

  it("keeps the focus at hand as it starts and ends", async () => {
    setup();
    await edit();
    expect(document.activeElement).toBe(button("Add"));
    fireEvent.click(button("Done"));
    expect(document.activeElement).toBe(button("Edit Home"));
  });

  it("starts each change from the one before", async () => {
    setup();
    await edit();
    for (let i = 0; i < 2; i++) {
      fireEvent.pointerDown(button("Move or resize Suggestions"), {
        button: 0,
        ctrlKey: false,
      });
      fireEvent.click(
        await screen.findByRole("menuitem", { name: "Narrower" }),
      );
      await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    }
    expect(saved().map((layout) => layout?.[0].w)).toEqual([3, 2]);
  });

  it("closes the gap of a module that could not be read", async () => {
    mocks.homeLayoutGet.mockResolvedValue([suggestions, { ...opened, y: 5 }]);
    setup();
    await edit();
    // Where it is shown is where its menu starts from.
    expect(place(region("Recently opened"))).toBe("0,500 1200x234");
    fireEvent.pointerDown(button("Move or resize Recently opened"), {
      button: 0,
      ctrlKey: false,
    });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Move up" }));
    await waitFor(() =>
      expect(place(region("Recently opened"))).toBe("0,0 1200x234"),
    );
  });

  it("offers a module when there is none", async () => {
    mocks.homeLayoutGet.mockResolvedValue([]);
    setup();
    await screen.findByText("There is nothing on Home yet.");
    await add("Favorites");
    await link(21);
    expect(saved()).toHaveLength(1);
  });
});

it("searches for nothing until the layout is read", async () => {
  let answerLayout: (layout: HomeLayout | null) => void = () => {};
  mocks.homeLayoutGet.mockReturnValue(
    new Promise((resolve) => (answerLayout = resolve)),
  );
  setup();
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(mocks.filesSearch).not.toHaveBeenCalled();
  expect(mocks.filesRandom).not.toHaveBeenCalled();
  answerLayout(null);
  await ready();
});

it("keeps the modules in reading order for Tab", async () => {
  mocks.homeLayoutGet.mockResolvedValue([...DEFAULT_LAYOUT].reverse());
  setup();
  await ready();
  expect(
    screen.getAllByRole("heading").map((heading) => heading.textContent),
  ).toEqual(TITLES);
});

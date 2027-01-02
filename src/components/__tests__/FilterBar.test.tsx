// The bar's job is that no condition is ever applied invisibly: what is on the
// primary row shows in its own control, and what is folded into the panel shows
// as a count on the trigger.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import type { SearchQuery } from "@/ipc/types";
import type { SmartCollection } from "@/lib/smartCollections";

// The saved searches main holds: every change answers with what it stored.
const main = vi.hoisted(() => ({
  collections: [] as SmartCollection[],
  defaultId: null as string | null,
}));
const stored = () =>
  Promise.resolve({ collections: main.collections, defaultId: main.defaultId });

vi.mock("@/ipc/client", () => ({
  api: {
    appStatus: () =>
      Promise.resolve({ ready: true, workspaceId: "ws-test", root: "/m" }),
    tagsListAll: () => Promise.resolve({ tags: [], truncated: false }),
    smartCollectionRemove: (id: string) => {
      main.collections = main.collections.filter((c) => c.id !== id);
      if (main.defaultId === id) main.defaultId = null;
      return stored();
    },
    smartCollectionSetDefault: (id: string | null) => {
      main.defaultId = id;
      return stored();
    },
  },
  ALL_ID: "__all__",
}));

beforeEach(() => {
  main.collections = [];
  main.defaultId = null;
});

const { FilterBar } = await import("@/components/FilterBar");
const { I18nProvider } = await import("@/i18n/I18nProvider");
const { smartCollectionsQuery } = await import("@/hooks/useSmartCollections");

function setup(initial: SearchQuery = {}) {
  const seen = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // Loaded before the first render, as renderApp does.
  qc.setQueryData(smartCollectionsQuery.queryKey, {
    collections: main.collections,
    defaultId: main.defaultId,
  });
  function Harness() {
    const [q, setQ] = useState<SearchQuery>(initial);
    return (
      <QueryClientProvider client={qc}>
        <I18nProvider>
          <FilterBar
            value={q}
            onChange={(next) => {
              seen(next);
              setQ(next);
            }}
          />
        </I18nProvider>
      </QueryClientProvider>
    );
  }
  render(<Harness />);
  return {
    seen,
    latest: () => seen.mock.calls.at(-1)?.[0] as SearchQuery | undefined,
  };
}

const badge = () => document.querySelector('[data-slot="more-filters-badge"]');
const trigger = () =>
  document.querySelector('[data-slot="more-filters-trigger"]') as HTMLElement;
const panel = () => document.querySelector('[data-slot="more-filters-panel"]');
const chips = () =>
  Array.from(
    document.querySelectorAll<HTMLElement>('[data-slot="filter-chip"]'),
  );

describe("collapsed-condition badge", () => {
  it("is absent from the DOM when nothing is folded away", () => {
    setup({});
    // Absent, not rendered empty — an empty pill would read as a live count.
    expect(badge()).toBeNull();
  });

  it("does not count conditions that are visible on the primary row", () => {
    setup({ kinds: ["video"], favorite: true, ratingMin: 3 });
    expect(badge()).toBeNull();
  });

  it("counts a condition set inside the panel", () => {
    setup({ played: false });
    expect(badge()?.textContent).toBe("1");
  });

  it("counts a non-default sort alongside the other panel conditions", () => {
    setup({ played: false, sort: "name" });
    expect(badge()?.textContent).toBe("2");
  });

  it("names the count in the trigger's accessible name", () => {
    setup({ played: false });
    expect(trigger().getAttribute("aria-label")).toContain("1");
  });
});

describe("kind toggles", () => {
  const group = () => screen.getByRole("group", { name: "Filter by kind" });
  const toggle = (name: string) =>
    within(group()).getByRole("button", { name });
  const pressed = () =>
    within(group())
      .getAllByRole("button")
      .filter((b) => b.getAttribute("aria-pressed") === "true")
      .map((b) => b.textContent);

  it("presses All when no kind is set", () => {
    setup({});
    expect(pressed()).toEqual(["All"]);
  });

  it("presses every selected kind and not All", () => {
    setup({ kinds: ["video", "image"] });
    expect(pressed()).toEqual(["Video", "Image"]);
  });

  it("adds a kind to the selection on click", () => {
    const { latest } = setup({ kinds: ["video"] });
    fireEvent.click(toggle("Image"));
    expect(latest()?.kinds).toEqual(["video", "image"]);
  });

  it("removes a selected kind on click, back to every kind when none is left", () => {
    const { latest } = setup({ kinds: ["video"] });
    fireEvent.click(toggle("Video"));
    expect(latest()?.kinds).toBeUndefined();
  });

  it("treats turning on the last kind as every kind", () => {
    const { latest } = setup({ kinds: ["video", "image"] });
    fireEvent.click(toggle("Audio"));
    expect(latest()?.kinds).toBeUndefined();
  });

  it("clears the selection in one click with All", () => {
    const { latest } = setup({ kinds: ["video", "audio"] });
    fireEvent.click(toggle("All"));
    expect(latest()?.kinds).toBeUndefined();
  });

  it("keeps a kind it has no toggle for while toggling the others", () => {
    // A saved search from a newer build can carry a kind this one does not list.
    const { latest } = setup({ kinds: ["document"] });
    expect(pressed()).toEqual([]);
    fireEvent.click(toggle("Video"));
    expect(latest()?.kinds).toEqual(["video", "document"]);
  });
});

describe("the panel", () => {
  it("opens from its trigger and closes on Escape", async () => {
    setup({});
    expect(panel()).toBeNull();

    fireEvent.click(trigger());
    await waitFor(() => expect(panel()).not.toBeNull());

    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    });
    await waitFor(() => expect(panel()).toBeNull());
  });

  it("sets the play state from its segmented control", async () => {
    const { latest } = setup({});
    fireEvent.click(trigger());
    await waitFor(() => expect(panel()).not.toBeNull());

    const playGroup = document.querySelector(
      '[data-slot="play-state-group"]',
    ) as HTMLElement;
    const segments = within(playGroup).getAllByRole("radio");
    // All / Played / In progress / Unplayed.
    expect(segments).toHaveLength(4);
    expect(segments[0].getAttribute("aria-checked")).toBe("true");

    fireEvent.click(segments[3]);
    expect(latest()?.played).toBe(false);
    expect(latest()?.inProgress).toBeUndefined();
    expect(badge()?.textContent).toBe("1");
  });

  it("sets and clears In progress, which excludes the played filter", async () => {
    const { latest } = setup({ played: false });
    fireEvent.click(trigger());
    await waitFor(() => expect(panel()).not.toBeNull());

    const playGroup = document.querySelector(
      '[data-slot="play-state-group"]',
    ) as HTMLElement;
    const segments = within(playGroup).getAllByRole("radio");
    expect(segments[3].getAttribute("aria-checked")).toBe("true");

    fireEvent.click(segments[2]);
    expect(latest()?.inProgress).toBe(true);
    expect(latest()?.played).toBeUndefined();
    expect(badge()?.textContent).toBe("1");

    fireEvent.click(segments[0]);
    expect(latest()?.inProgress).toBeUndefined();
    expect(latest()?.played).toBeUndefined();
  });

  it("keeps a condition set inside it applied after it closes", async () => {
    const { latest } = setup({});
    fireEvent.click(trigger());
    await waitFor(() => expect(panel()).not.toBeNull());

    // The duplicates toggle is the one panel control jsdom can drive directly;
    // the selects are Radix widgets that need real pointer events.
    const duplicates = screen
      .getAllByRole("button", { pressed: false })
      .find((el) => el.closest('[data-slot="more-filters-panel"]'));
    fireEvent.click(duplicates!);
    expect(latest()?.duplicates).toBe(true);

    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    });
    await waitFor(() => expect(panel()).toBeNull());

    // Still applied, and now reported by the badge: duplicates also selects the
    // hash sort, so two conditions are genuinely on.
    expect(badge()?.textContent).toBe("2");
  });
});

describe("saved searches", () => {
  it("applies a saved query and updates the chips and the badge together", async () => {
    main.collections = [
      {
        id: "sc-1",
        name: "Unplayed videos",
        query: { kinds: ["video"], played: false },
        createdAt: 0,
        updatedAt: 0,
      },
    ];
    const { latest } = setup({});

    fireEvent.pointerDown(
      screen.getByRole("button", { name: "Smart collections" }),
      { button: 0, ctrlKey: false, pointerType: "mouse" },
    );
    fireEvent.click(await screen.findByText("Unplayed videos"));

    await waitFor(() => expect(latest()?.kinds).toEqual(["video"]));
    expect(latest()?.played).toBe(false);
    // Both read-back surfaces come from the same derivation, so neither can lag.
    expect(chips()).toHaveLength(2);
    expect(badge()?.textContent).toBe("1");
  });
});

describe("the chip row", () => {
  it("is absent from the DOM when nothing is filtering", () => {
    setup({});
    expect(chips()).toHaveLength(0);
  });

  it("shows one chip per active condition, from both the row and the panel", () => {
    setup({ kinds: ["video"], favorite: true, played: false });
    expect(chips()).toHaveLength(3);
  });

  it("reports a non-default sort as both a badge count and a named chip", () => {
    setup({ sort: "name" });
    expect(badge()?.textContent).toBe("1");
    // The badge alone says only that something is set inside the panel.
    expect(chips().map((c) => c.textContent)).toEqual([
      expect.stringContaining("Sort order"),
    ]);
  });

  it("names the added date, which Home's Favorites open with", () => {
    setup({ sort: "addedAt", sortDir: "desc" });
    expect(chips()[0].textContent).toContain("Added date / Descending");
  });

  it("restores the default sort when its chip is removed", () => {
    const { latest } = setup({
      sort: "name",
      sortDir: "asc",
      kinds: ["video"],
    });
    const sortChip = chips().find((c) => c.textContent?.includes("Sort order"));
    fireEvent.click(within(sortChip!).getByRole("button"));

    expect(latest()?.sort).toBeUndefined();
    expect(latest()?.sortDir).toBeUndefined();
    expect(latest()?.kinds).toEqual(["video"]);
  });

  it("removes only its own condition", () => {
    const { latest } = setup({ kinds: ["video"], favorite: true });
    const kindChip = chips().find((c) => c.textContent?.includes("Video"));
    fireEvent.click(within(kindChip!).getByRole("button"));

    expect(latest()?.kinds).toBeUndefined();
    expect(latest()?.favorite).toBe(true);
  });

  it("clears free text without disturbing the tag directives beside it", () => {
    const { latest } = setup({ q: "sunset tag:beach" });
    const textChip = chips().find((c) => c.textContent?.includes("sunset"));
    fireEvent.click(within(textChip!).getByRole("button"));

    expect(latest()?.q).toBe("tag:beach");
  });

  it("gives a tag directive its own chip, duplicating the search box on purpose", () => {
    // The row is meant to be the whole answer to "what is narrowing this list";
    // a condition visible only inside another control is one you have to know
    // to go looking for.
    const { latest } = setup({ q: "sunset tag:beach" });
    const tagChip = chips().find((c) => c.textContent?.includes("beach"));
    expect(tagChip).toBeTruthy();

    fireEvent.click(within(tagChip!).getByRole("button"));
    expect(latest()?.q).toBe("sunset");
  });

  it("keeps clear-all outside the scrolling chips", () => {
    setup({ q: "sunset tag:beach", kinds: ["video"], favorite: true });
    const track = document.querySelector('[data-slot="filter-chip-track"]');
    expect(track).not.toBeNull();
    // Every chip scrolls; the way out of the filter set does not.
    for (const chip of chips()) expect(track!.contains(chip)).toBe(true);
    expect(track!.contains(screen.getByText("Clear all"))).toBe(false);
  });

  it("clears everything at once, search text included", () => {
    const { latest } = setup({ q: "sunset", kinds: ["video"], played: false });
    const clear = screen.getByRole("button", { name: "Clear all" });
    clear.focus();
    fireEvent.click(clear, { detail: 0 });

    expect(latest()).toEqual({});
    expect(chips()).toHaveLength(0);
    expect(badge()).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });
});

describe("the default saved search", () => {
  const store = (defaultId?: string) => {
    main.collections = [
      {
        id: "sc-1",
        name: "Rated videos",
        query: { kinds: ["video"], sort: "rating" },
        createdAt: 0,
        updatedAt: 0,
      },
    ];
    main.defaultId = defaultId ?? null;
  };
  const openMenu = () =>
    fireEvent.pointerDown(
      screen.getByRole("button", { name: "Smart collections" }),
      { button: 0, ctrlKey: false, pointerType: "mouse" },
    );

  it("is picked from the menu without opening the search", async () => {
    store();
    const { seen } = setup({});
    openMenu();
    const star = await screen.findByRole("menuitem", {
      name: "Set as default: Rated videos",
    });
    fireEvent.click(star);

    await waitFor(() => expect(main.defaultId).toBe("sc-1"));
    expect(seen).not.toHaveBeenCalled();
  });

  it("is reached from its row with the arrow keys and toggled with Enter", async () => {
    store();
    const { seen } = setup({});
    openMenu();
    const row = await screen.findByRole("menuitem", {
      name: /^Rated videos/,
    });
    row.focus();
    fireEvent.keyDown(row, { key: "ArrowDown" });
    const star = screen.getByRole("menuitem", { name: /^Set as default/ });
    // Roving focus moves on a timeout.
    await waitFor(() => expect(document.activeElement).toBe(star));

    fireEvent.keyDown(star, { key: "Enter" });
    await waitFor(() => expect(main.defaultId).toBe("sc-1"));
    // Toggling neither opens the search nor closes the menu.
    expect(seen).not.toHaveBeenCalled();
    expect(
      await screen.findByRole("menuitem", {
        name: "Remove default: Rated videos",
      }),
    ).toBeTruthy();
  });

  it("deletes a saved search from its own item, leaving the menu open", async () => {
    store("sc-1");
    const { seen } = setup({});
    openMenu();
    fireEvent.click(
      await screen.findByRole("menuitem", {
        name: "Delete collection: Rated videos",
      }),
    );

    expect(await screen.findByText("No saved searches yet.")).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: /Rated videos/ })).toBeNull();
    expect(seen).not.toHaveBeenCalled();
    expect(main.defaultId).toBeNull();
  });

  it("hands focus to the next row after a delete", async () => {
    main.collections = ["First", "Second"].map((name, i) => ({
      id: `sc-${i}`,
      name,
      query: { kinds: ["video"] },
      createdAt: 0,
      updatedAt: 0,
    }));
    setup({});
    openMenu();
    const del = await screen.findByRole("menuitem", {
      name: "Delete collection: First",
    });
    del.focus();
    fireEvent.keyDown(del, { key: "Enter" });

    const next = screen.getByRole("menuitem", { name: /^Second/ });
    await waitFor(() => expect(document.activeElement).toBe(next));
  });

  it("is where Clear all returns", () => {
    store("sc-1");
    const { latest } = setup({ q: "cat" });
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(latest()).toEqual({ kinds: ["video"], sort: "rating" });
  });

  it("empties the filter on Clear all once it is shown", () => {
    store("sc-1");
    const { latest } = setup({ kinds: ["video"], sort: "rating" });
    fireEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(latest()).toEqual({});
  });

  it("gives its sort back when the sort chip is removed", () => {
    store("sc-1");
    const { latest } = setup({ sort: "name" });
    const sortChip = chips().find((c) => c.textContent?.includes("Sort order"));
    fireEvent.click(within(sortChip!).getByRole("button"));
    expect(latest()).toEqual({ sort: "rating" });
  });
});

describe("date ranges in the panel", () => {
  /** Unix seconds of a local wall-clock time. */
  const at = (y: number, m: number, d: number, h = 0, min = 0, sec = 0) =>
    Math.floor(new Date(y, m - 1, d, h, min, sec).getTime() / 1000);
  const input = (name: string) =>
    within(panel() as HTMLElement).getByLabelText<HTMLInputElement>(name);

  it.each([
    ["Captured date", "capturedFrom", "capturedTo"],
    ["Created date", "btimeFrom", "btimeTo"],
    ["Added date", "addedFrom", "addedTo"],
    ["Played date", "playedFrom", "playedTo"],
  ] as const)("narrows by %s, whole days at both ends", (label, from, to) => {
    const { latest } = setup();
    fireEvent.click(trigger());

    fireEvent.change(input(`${label}: From`), {
      target: { value: "2026-03-10" },
    });
    expect(latest()).toEqual({ [from]: at(2026, 3, 10) });
    fireEvent.change(input(`${label}: To`), {
      target: { value: "2026-03-12" },
    });
    expect(latest()).toEqual({
      [from]: at(2026, 3, 10),
      [to]: at(2026, 3, 12, 23, 59, 59),
    });
    // Each end bounds the other, and the range reads back as one chip.
    expect(input(`${label}: From`).max).toBe("2026-03-12");
    expect(input(`${label}: To`).min).toBe("2026-03-10");
    expect(chips().map((c) => c.textContent)).toEqual([
      expect.stringContaining(`${label}: `),
    ]);

    fireEvent.change(input(`${label}: From`), { target: { value: "" } });
    expect(latest()?.[from]).toBeUndefined();
    expect(latest()?.[to]).toBe(at(2026, 3, 12, 23, 59, 59));
  });
});

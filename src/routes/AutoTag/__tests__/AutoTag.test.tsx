// @vitest-environment jsdom
// happy-dom does not reflect aria-* attributes to element properties (ariaSelected and so on).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { onSearchLibrary } from "@/lib/ui-events";
import AutoTag from "@/routes/AutoTag";
import { resetViewState } from "@/routes/AutoTag/viewState";
import {
  createTestQueryClient,
  renderWithProviders,
} from "@/test/renderWithProviders";
import { fakeRuleWorker } from "./fakeRuleWorker";
import {
  defaultAutoTagConfig,
  type AutoTagApplyResult,
  type AutoTagAssignment,
  type AutoTagConfig,
  type AutoTagEditTarget,
  type AutoTagLibrary,
} from "@shared/autoTag";

const mocks = vi.hoisted(() => ({
  /** What one write's places may add up to; lowered by the case splitting by it. */
  placeChars: null as number | null,
  autoTagGet: vi.fn<() => Promise<AutoTagConfig>>(),
  autoTagSet: vi.fn<(config: AutoTagConfig) => Promise<void>>(),
  autoTagFiles: vi.fn<() => Promise<AutoTagLibrary>>(),
  autoTagApply:
    vi.fn<(a: AutoTagAssignment[]) => Promise<AutoTagApplyResult>>(),
  autoTagUndo: vi.fn<(ids: string[]) => Promise<number>>(),
  autoTagReapply: vi.fn<() => Promise<{ files: number; added: number }>>(),
  autoTagEdit: vi.fn<
    (
      targets: AutoTagEditTarget[],
      add: string[],
      remove: string[],
    ) => Promise<{
      files: number;
      skipped: number;
      moved: number;
      added: number;
      removed: number;
    }>
  >(),
  workspaceSwitch: vi.fn<(id: string) => Promise<void>>(),
}));

// A short deadline for the rule worker, for the case that waits on it.
vi.mock("@shared/autoTag", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@shared/autoTag")>();
  return {
    ...actual,
    AUTO_TAG_CHUNK_TIMEOUT_MS: 100,
    get MAX_AUTO_TAG_PLACE_CHARS() {
      return mocks.placeChars ?? actual.MAX_AUTO_TAG_PLACE_CHARS;
    },
  };
});

vi.mock("@/ipc/client", () => ({
  api: {
    autoTagGet: () => mocks.autoTagGet(),
    autoTagSet: (config: AutoTagConfig) => mocks.autoTagSet(config),
    autoTagFiles: () => mocks.autoTagFiles(),
    autoTagApply: (a: AutoTagAssignment[]) => mocks.autoTagApply(a),
    autoTagUndo: (ids: string[]) => mocks.autoTagUndo(ids),
    autoTagReapply: () => mocks.autoTagReapply(),
    // The names folder rules show their workspaces by.
    workspacesList: () =>
      Promise.resolve({
        workspaces: [
          // The virtual entry the list leads with: not a place for a rule.
          { id: "__all__", path: "", label: "All", active: false },
          { id: "ws", path: "/media/ws", label: "Media", active: true },
          { id: "other", path: "/media/other", label: "Other", active: false },
        ],
        collections: [],
        activeId: "ws",
      }),
    autoTagEdit: (
      targets: AutoTagEditTarget[],
      add: string[],
      remove: string[],
    ) => mocks.autoTagEdit(targets, add, remove),
    workspaceSwitch: (id: string) => mocks.workspaceSwitch(id),
  },
}));

const NAMES = [
  "ABCD-123 Morning yoga routine.mp4",
  "ABCD-124 Evening yoga stretch.mp4",
  "[Trip] Harbor walk.mp4",
  "[Trip] Harbor picnic.mp4",
  "IMG-2041.jpg",
];

/**
 * The configuration most cases start from: the built-in rules switched on, as
 * a user who wants them has them (they ship switched off) — parentheses
 * aside, which is the set these cases were written against.
 */
function sampleConfig(): AutoTagConfig {
  const config = defaultAutoTagConfig();
  return {
    ...config,
    rules: config.rules.map((rule) => ({
      ...rule,
      enabled: rule.id !== "paren",
    })),
  };
}

function library(): AutoTagLibrary {
  return {
    files: NAMES.map((name, i) => ({
      workspaceId: "ws",
      id: i + 1,
      name,
      folder: "",
      metaKey: `k${i}`,
      tags: i === 2 ? ["trip"] : [],
    })),
    total: NAMES.length,
    existingTags: ["trip"],
  };
}

/** The library with "Harbor" on one of the two files whose names hold it. */
function harborOnOne(): AutoTagLibrary {
  const lib = library();
  lib.files[2].tags = ["trip", "harbor"];
  lib.existingTags = ["trip", "harbor"];
  return lib;
}

async function renderScreen(tab?: string, queryClient?: QueryClient) {
  // At the screen's own route: a test that expects to land on the library
  // ("#/") would otherwise pass without anything having navigated.
  renderWithProviders(<AutoTag />, { route: "/auto-tag", queryClient });
  await screen.findByText("Pattern rules");
  // The rules' results, from the worker, a render after the rules arrive.
  await waitFor(() => expect(screen.queryByText("testing…")).toBeNull());
  if (tab) fireEvent.click(screen.getByRole("tab", { name: new RegExp(tab) }));
}

/** The config most recently written back to main. */
async function lastSaved(): Promise<AutoTagConfig> {
  await waitFor(() => expect(mocks.autoTagSet).toHaveBeenCalled(), {
    timeout: 2000,
  });
  return mocks.autoTagSet.mock.calls.at(-1)![0];
}

/**
 * Waits until the file list has been read `times` times and drawn again.
 * Until the rules have run over the names it brings, the suggestions are
 * empty, so a test that looks for a row as soon as the call is made finds
 * either the old list or none, depending on timing.
 */
async function reloaded(times: number) {
  await waitFor(() => expect(mocks.autoTagFiles).toHaveBeenCalledTimes(times));
  await act(() => mocks.autoTagFiles.mock.results[times - 1].value);
  // The rules run again over the new names; the fake worker answers at once,
  // the real one would not, so wait for them rather than count on it.
  await waitFor(() => {
    expect(screen.queryAllByText("testing…")).toHaveLength(0);
    expect(screen.queryAllByText("Analyzing file names…")).toHaveLength(0);
  });
}

describe("AutoTag", () => {
  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => {
    vi.clearAllMocks();
    // The rules run in a worker, answering at once here.
    vi.stubGlobal("Worker", fakeRuleWorker());
    resetViewState();
    localStorage.clear();
    localStorage.setItem("meguri.lang", "en");
    mocks.autoTagGet.mockResolvedValue(sampleConfig());
    mocks.autoTagFiles.mockResolvedValue(library());
    mocks.autoTagSet.mockResolvedValue();
    mocks.autoTagUndo.mockResolvedValue(1);
    mocks.workspaceSwitch.mockResolvedValue();
    mocks.autoTagEdit.mockImplementation((targets) => {
      const files = targets.reduce((n, g) => n + g.fileIds.length, 0);
      return Promise.resolve({
        files,
        skipped: 0,
        moved: 0,
        added: 0,
        removed: files,
      });
    });
    mocks.autoTagApply.mockImplementation((assignments) =>
      Promise.resolve({
        files: assignments.reduce((n, a) => n + a.fileIds.length, 0),
        moved: 0,
        added: assignments.reduce(
          (n, a) => n + a.fileIds.length * a.tags.length,
          0,
        ),
        undoId: "undo-1",
      }),
    );
  });

  it("moves focus into the view on open", async () => {
    await renderScreen();
    const panel = document.querySelector<HTMLElement>(
      '[data-slot="modal-panel"]',
    );
    expect(panel?.contains(document.activeElement)).toBe(true);
  });

  it("lists the rules with how many files each would tag and tests the selected one", async () => {
    await renderScreen();
    expect(
      screen.getByText(
        "4 active rules · 0 keywords · 0 folder rules · 5 files",
        {
          exact: false,
        },
      ),
    ).toBeTruthy();
    // The code-prefix rule tags the two ABCD files; IMG is excluded.
    expect(screen.getByText("2 of 5 would be tagged")).toBeTruthy();
    expect(screen.getAllByText("ABCD").length).toBeGreaterThan(0);
    expect(screen.getByText("Excluded")).toBeTruthy();
    // Nothing was edited, so nothing is written back.
    expect(mocks.autoTagSet).not.toHaveBeenCalled();
  });

  it("ships the built-in rules switched off", async () => {
    mocks.autoTagGet.mockResolvedValue(defaultAutoTagConfig());
    await renderScreen();
    expect(
      screen.getByText(
        "0 active rules · 0 keywords · 0 folder rules · 5 files",
        {
          exact: false,
        },
      ),
    ).toBeTruthy();
    // As shipped already: there is nothing to reset.
    expect(screen.getByRole("button", { name: "Reset" })).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("resets the built-in rules to how they ship, keeping the rules added", async () => {
    const config = sampleConfig();
    mocks.autoTagGet.mockResolvedValue({
      ...config,
      rules: [
        // Edited, and one of the built-in rules deleted altogether.
        { ...config.rules[0], pattern: "^(X+)-\\d+" },
        ...config.rules.slice(2),
        { ...config.rules[0], id: "mine", name: "Mine", pattern: "^(Y+)" },
      ],
    });
    await renderScreen();
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    // It asks first; the answer is the dialog's own button.
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Reset" }));

    const saved = await lastSaved();
    expect(saved.rules).toEqual([
      ...defaultAutoTagConfig().rules,
      expect.objectContaining({ id: "mine", pattern: "^(Y+)", enabled: true }),
    ]);
    expect(saved.rules.slice(0, 5).some((rule) => rule.enabled)).toBe(false);
  });

  it("grows to fill the window and back, and remembers which", async () => {
    const first = renderWithProviders(<AutoTag />, { route: "/auto-tag" });
    await screen.findByText("Pattern rules");
    const panel = () => screen.getByRole("dialog").firstElementChild!;
    // The centred panel to begin with: capped in width.
    expect(panel().className).toContain("max-w-[1160px]");
    fireEvent.click(screen.getByRole("button", { name: "Enlarge modal" }));
    expect(panel().className).not.toContain("max-w-[1160px]");
    expect(localStorage.getItem("meguri.autoTag.modalSize")).toContain("large");
    first.unmount();

    // Reopened, it is the size it was left at, and can be brought back.
    renderWithProviders(<AutoTag />, { route: "/auto-tag" });
    await screen.findByText("Pattern rules");
    expect(panel().className).not.toContain("max-w-[1160px]");
    fireEvent.click(screen.getByRole("button", { name: "Shrink modal" }));
    expect(panel().className).toContain("max-w-[1160px]");
  });

  it("lists a rule's excluded values, to add to, find in and remove from", async () => {
    await renderScreen();
    // The built-in rule's own list, a row each.
    expect(screen.getByText("3 values")).toBeTruthy();
    const remove = (value: string) =>
      screen.queryByRole("button", { name: `Remove “${value}”` });
    expect(remove("IMG")).toBeTruthy();
    expect(remove("MVI")).toBeTruthy();

    // Adding takes several at once and passes over what is listed already,
    // whatever its case.
    const field = screen.getByLabelText("Add a value, or type to find one");
    const add = screen.getByRole("button", { name: "Add" });
    expect(add).toHaveProperty("disabled", true);
    fireEvent.change(field, { target: { value: "img" } });
    expect(add).toHaveProperty("disabled", true);
    fireEvent.change(field, { target: { value: "ABCD, img" } });
    // A list pasted a value to a line is taken apart, not run together.
    fireEvent.paste(field, {
      clipboardData: { getData: () => "GOPR\r\nimg\n" },
    });
    expect(field).toHaveProperty("value", "ABCD, img, GOPR, img");
    fireEvent.click(add);
    expect((await lastSaved()).rules[0].exclude).toBe(
      "IMG\nDSC\nMVI\nABCD\nGOPR",
    );
    expect(screen.getByText("5 values")).toBeTruthy();
    expect(field).toHaveProperty("value", "");
    // It counts at once: ABCD is excluded now.
    expect(screen.getByText("0 of 5 would be tagged")).toBeTruthy();

    // The same field finds a value among the many.
    fireEvent.change(field, { target: { value: "gop" } });
    expect(remove("GOPR")).toBeTruthy();
    expect(remove("IMG")).toBeNull();
    fireEvent.click(remove("GOPR")!);
    fireEvent.change(field, { target: { value: "" } });
    fireEvent.click(remove("ABCD")!);
    await waitFor(async () =>
      expect((await lastSaved()).rules[0].exclude).toBe("IMG\nDSC\nMVI"),
    );
    expect(screen.getByText("2 of 5 would be tagged")).toBeTruthy();

    // Enter adds as the button does.
    fireEvent.change(field, { target: { value: "PXL" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(remove("PXL")).toBeTruthy();
  });

  it("flags an invalid pattern and still saves the edit", async () => {
    await renderScreen();
    fireEvent.change(screen.getByDisplayValue("^([A-Z]{2,6})-\\d{2,5}"), {
      target: { value: "(" },
    });
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByText("0 of 5 would be tagged")).toBeTruthy();
    expect((await lastSaved()).rules[0].pattern).toBe("(");
  });

  it("shows what the files carry when a pass over the library failed partway", async () => {
    mocks.autoTagReapply.mockRejectedValue(new Error("timed out"));
    await renderScreen();
    fireEvent.click(
      screen.getByRole("button", { name: "Apply to existing files" }),
    );
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Apply to existing files",
      }),
    );
    // What was written before the failure is read back rather than lost.
    await reloaded(2);
    expect(screen.queryByText(/^Added /)).toBeNull();
  });

  it("applies on scan from the start, until turned off", async () => {
    await renderScreen();
    const scan = screen.getByRole("switch", { name: "Apply when scanning" });
    expect(scan.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(scan);
    expect((await lastSaved()).applyOnScan).toBe(false);
  });

  it("registers a keyword and shows the files it finds", async () => {
    mocks.autoTagGet.mockResolvedValue({
      ...sampleConfig(),
      keywords: [
        { id: "k1", terms: ["Harbor"], tags: ["Harbor"], mode: "word" },
      ],
    });
    await renderScreen("Keywords");
    // "Term, term, term" in one line, then Enter.
    const add = screen.getByLabelText(/Add a keyword/);
    fireEvent.change(add, { target: { value: "Yoga, ヨガ, stretch" } });
    fireEvent.keyDown(add, { key: "Enter" });

    // The new entry is selected: the pane switches from the first to it.
    expect(
      screen
        .getByRole("button", { name: /^Yoga/ })
        .getAttribute("aria-current"),
    ).toBe("true");
    expect(screen.getByText("Terms to find")).toBeTruthy();
    expect(screen.getByText("Matching files")).toBeTruthy();
    expect(screen.getAllByText("2 files").length).toBeGreaterThan(0);
    // The first term names the tag, to begin with.
    expect((await lastSaved()).keywords).toMatchObject([
      { terms: ["Harbor"] },
      { terms: ["Yoga", "ヨガ", "stretch"], tags: ["Yoga"], mode: "word" },
    ]);
    // A term an entry already has makes no second entry.
    fireEvent.change(add, { target: { value: "Trip, harbor" } });
    fireEvent.keyDown(add, { key: "Enter" });
    expect(screen.queryByRole("button", { name: /^Trip/ })).toBeNull();
    expect((await lastSaved()).keywords).toHaveLength(2);

    // The rules are on their own tab, with their own pane.
    fireEvent.click(screen.getByRole("tab", { name: "Regex" }));
    fireEvent.click(screen.getByRole("button", { name: /Square brackets/ }));
    expect(screen.getByText("2 of 5 would be tagged")).toBeTruthy();
    expect(screen.queryByText("Matching files")).toBeNull();
  });

  it("searches the library for a keyword's terms as alternatives", async () => {
    mocks.autoTagGet.mockResolvedValue({
      ...sampleConfig(),
      keywords: [
        {
          id: "k1",
          terms: ["Yoga", "ヨガ", "morning stretch"],
          tags: ["Yoga"],
          mode: "word",
        },
      ],
    });
    const asked: string[][] = [];
    const off = onSearchLibrary((tokens) => asked.push(tokens));
    await renderScreen("Keywords");
    fireEvent.click(screen.getByRole("button", { name: /^Yoga/ }));
    fireEvent.click(screen.getByRole("button", { name: "Search the library" }));
    off();

    // One token, any of the terms; quoted because one of them has a space.
    expect(asked).toEqual([['"Yoga|ヨガ|morning stretch"']]);
    // And the screen closes onto the library.
    expect(window.location.hash).toBe("#/");
  });

  it("stops filtering the dictionary once the filter box is gone", async () => {
    const entry = (i: number) => ({
      id: `k${i}`,
      terms: [i === 0 ? "Yoga" : `Word${i}`],
      tags: [i === 0 ? "Yoga" : `Word${i}`],
      mode: "word" as const,
    });
    mocks.autoTagGet.mockResolvedValue({
      ...sampleConfig(),
      keywords: Array.from({ length: 9 }, (_, i) => entry(i)),
    });
    await renderScreen("Keywords");
    const filter = screen.getByLabelText("Filter keywords");
    fireEvent.change(filter, { target: { value: "nothing" } });
    expect(screen.getByText("No keyword matches the filter.")).toBeTruthy();

    fireEvent.change(filter, { target: { value: "yoga" } });
    fireEvent.click(screen.getByRole("button", { name: /^Yoga/ }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    // Eight left: the box is gone, and so is its filter.
    expect(screen.queryByLabelText("Filter keywords")).toBeNull();
    expect(screen.getByRole("button", { name: /^Word1/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Word8/ })).toBeTruthy();
  });

  describe("renaming a condition's tag", () => {
    /** "Harbor" finds files 3 and 4; file 3 carries the tag. */
    const withKeyword = () => {
      mocks.autoTagGet.mockResolvedValue({
        ...sampleConfig(),
        keywords: [
          { id: "k1", terms: ["Harbor"], tags: ["Harbor"], mode: "word" },
        ],
      });
      mocks.autoTagFiles.mockResolvedValue(harborOnOne());
    };
    /** Click the tag's chip, type over it, Enter. */
    const rename = (from: string, to: string) => {
      fireEvent.click(
        screen.getByRole("button", { name: `Rename tag “${from}”` }),
      );
      const field = screen.getByLabelText(`Rename tag “${from}”`);
      fireEvent.change(field, { target: { value: to } });
      fireEvent.keyDown(field, { key: "Enter" });
    };

    it("moves the files the keyword finds to the new tag, after a question", async () => {
      withKeyword();
      await renderScreen("Keywords");
      rename("Harbor", "Port");
      expect((await lastSaved()).keywords).toMatchObject([{ tags: ["Port"] }]);

      // Only the file that carries the old tag is asked about.
      const dialog = await screen.findByRole("alertdialog");
      expect(within(dialog).getByText("Move files to “Port”?")).toBeTruthy();
      expect(mocks.autoTagEdit).not.toHaveBeenCalled();
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Replace on 1 file" }),
      );
      // One edit: the new tag on, the old one — as the file spells it — off,
      // so no file is left with neither.
      await waitFor(() =>
        expect(mocks.autoTagEdit).toHaveBeenCalledWith(
          [{ workspaceId: "ws", fileIds: [3], places: [NAMES[2]] }],
          ["Port"],
          ["harbor"],
        ),
      );
      expect(mocks.autoTagEdit).toHaveBeenCalledTimes(1);
      expect(mocks.autoTagApply).not.toHaveBeenCalled();

      // The screen reads the file as carrying the new tag: renamed back, it
      // is the one asked about again.
      rename("Port", "Quay");
      const again = await screen.findByRole("alertdialog");
      expect(within(again).getByText("Move files to “Quay”?")).toBeTruthy();
      expect(
        within(again).getByRole("button", { name: "Replace on 1 file" }),
      ).toBeTruthy();
    });

    it("shows what the files carry when the edit failed", async () => {
      withKeyword();
      mocks.autoTagEdit.mockRejectedValue(new Error("locked"));
      await renderScreen("Keywords");
      rename("Harbor", "Port");
      fireEvent.click(
        await screen.findByRole("button", { name: "Replace on 1 file" }),
      );
      // Read again rather than guessed at; the setting stays renamed.
      await reloaded(2);
      expect((await lastSaved()).keywords).toMatchObject([{ tags: ["Port"] }]);
    });

    it("changes the setting only when the question is declined", async () => {
      withKeyword();
      await renderScreen("Keywords");
      rename("Harbor", "Port");
      fireEvent.click(
        await screen.findByRole("button", { name: "Setting only" }),
      );
      expect((await lastSaved()).keywords).toMatchObject([{ tags: ["Port"] }]);
      expect(mocks.autoTagEdit).not.toHaveBeenCalled();
    });

    it("asks nothing for another spelling of the same tag", async () => {
      // File 3 carries "harbor"; the entry's tag is spelt "Harbor".
      withKeyword();
      await renderScreen("Keywords");
      rename("Harbor", "HARBOR");
      // The library's own spelling is the one kept, and it is the same tag.
      expect((await lastSaved()).keywords).toMatchObject([
        { tags: ["harbor"] },
      ]);
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("asks nothing when no file carries the old tag, or the rename is given up", async () => {
      mocks.autoTagGet.mockResolvedValue({
        ...sampleConfig(),
        keywords: [
          { id: "k1", terms: ["Harbor"], tags: ["Harbor"], mode: "word" },
        ],
      });
      await renderScreen("Keywords");
      // Escape leaves the tag as it was, and the screen open.
      fireEvent.click(
        screen.getByRole("button", { name: "Rename tag “Harbor”" }),
      );
      fireEvent.keyDown(screen.getByLabelText("Rename tag “Harbor”"), {
        key: "Escape",
      });
      expect(
        screen.getByRole("button", { name: "Rename tag “Harbor”" }),
      ).toBeTruthy();

      rename("Harbor", "Port");
      expect((await lastSaved()).keywords).toMatchObject([{ tags: ["Port"] }]);
      expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("moves the files under a folder rule's folder", async () => {
      const placed = harborOnOne();
      placed.files[2].folder = "Trips/2024";
      placed.files[3].folder = "Trips";
      // Carries the tag too, but is not under the folder.
      placed.files[4].tags = ["harbor"];
      mocks.autoTagFiles.mockResolvedValue(placed);
      mocks.autoTagGet.mockResolvedValue({
        ...sampleConfig(),
        folders: [
          {
            id: "f1",
            workspaceId: "ws",
            folder: "Trips",
            tags: ["harbor"],
            enabled: true,
          },
        ],
      });
      await renderScreen("Folders");
      rename("harbor", "Port");
      fireEvent.click(
        await screen.findByRole("button", { name: "Replace on 1 file" }),
      );
      await waitFor(() =>
        expect(mocks.autoTagEdit).toHaveBeenCalledWith(
          [
            {
              workspaceId: "ws",
              fileIds: [3],
              places: [`Trips/2024/${NAMES[2]}`],
            },
          ],
          ["Port"],
          ["harbor"],
        ),
      );
      expect((await lastSaved()).folders).toMatchObject([{ tags: ["Port"] }]);
    });
  });

  it("filters a long list of folder rules by workspace, folder or tag", async () => {
    const rule = (i: number) => ({
      id: `f${i}`,
      workspaceId: i === 0 ? "other" : "ws",
      folder: i === 0 ? "Scans" : `Trips/${2000 + i}`,
      tags: [i === 0 ? "Scan" : `Trip${i}`],
      enabled: true,
    });
    mocks.autoTagGet.mockResolvedValue({
      ...sampleConfig(),
      folders: Array.from({ length: 9 }, (_, i) => rule(i)),
    });
    await renderScreen("Folders");
    const filter = screen.getByLabelText("Filter folder rules");
    fireEvent.change(filter, { target: { value: "nothing" } });
    expect(screen.getByText("No folder rule matches the filter.")).toBeTruthy();
    // By the workspace's name as the app shows it, once the names are known.
    fireEvent.change(filter, { target: { value: "other" } });
    await screen.findByRole("button", { name: /Other \/ Scans/ });
    expect(screen.queryByRole("button", { name: /Trips\/2001/ })).toBeNull();
    // By a tag.
    fireEvent.change(filter, { target: { value: "trip3" } });
    expect(screen.getByRole("button", { name: /Trips\/2003/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Trips\/2001/ })).toBeNull();
  });

  it("does not take the Enter that confirms an IME conversion as submit", async () => {
    await renderScreen("Keywords");
    const add = screen.getByLabelText(/Add a keyword/);
    fireEvent.change(add, { target: { value: "ヨガ" } });
    fireEvent.keyDown(add, { key: "Enter", isComposing: true });
    expect(screen.queryByText("Terms to find")).toBeNull();
    fireEvent.keyDown(add, { key: "Enter" });
    expect(screen.getByText("Terms to find")).toBeTruthy();
  });

  it("edits the selected keyword: terms, tags, match mode, removal", async () => {
    mocks.autoTagGet.mockResolvedValue({
      ...sampleConfig(),
      keywords: [{ id: "k1", terms: ["Yoga"], tags: ["Yoga"], mode: "word" }],
    });
    await renderScreen("Keywords");
    fireEvent.click(screen.getByRole("button", { name: /^Yoga/ }));

    const term = screen.getByLabelText("+ Add term (Enter)");
    fireEvent.change(term, { target: { value: "stretch" } });
    fireEvent.keyDown(term, { key: "Enter" });
    // Several tags, in the spelling the library already uses for one.
    const tag = screen.getByLabelText("+ Add tag (Enter)");
    fireEvent.change(tag, { target: { value: "Trip, Morning" } });
    fireEvent.keyDown(tag, { key: "Enter" });
    fireEvent.click(screen.getByRole("radio", { name: "Contains" }));
    expect((await lastSaved()).keywords).toMatchObject([
      {
        terms: ["Yoga", "stretch"],
        tags: ["Yoga", "trip", "Morning"],
        mode: "contains",
      },
    ]);
    // Taken off again, one at a time.
    fireEvent.click(screen.getByRole("button", { name: "Remove tag “Yoga”" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Remove term “stretch”" }),
    );
    await waitFor(async () =>
      expect((await lastSaved()).keywords).toMatchObject([
        { terms: ["Yoga"], tags: ["trip", "Morning"] },
      ]),
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(async () => expect((await lastSaved()).keywords).toEqual([]));
    // With the entry gone there is nothing to edit.
    expect(screen.getByText("No keywords yet.")).toBeTruthy();
    expect(screen.queryByText("Matching files")).toBeNull();
  });

  it("adds a folder rule, and suggests its tags for the files under the folder", async () => {
    // Two files in Trips/2024, one in a folder beside it, the rest at the root.
    const placed = library();
    placed.files[0].folder = "Trips/2024";
    placed.files[1].folder = "Trips/2024/day1";
    placed.files[4].folder = "Trips/2024b";
    mocks.autoTagFiles.mockResolvedValue(placed);
    await renderScreen("Folders");
    expect(screen.getByText("No folder rules yet.")).toBeTruthy();
    // Once the workspaces are known: a rule has to be for one of them.
    const add = screen.getByRole("button", { name: "+ Add a folder rule" });
    await waitFor(() => expect(add).toHaveProperty("disabled", false));
    fireEvent.click(add);

    // It starts as the whole of the workspace the files are in, named as the
    // app names it, with nothing to add yet.
    expect(screen.getByLabelText("Workspace").textContent).toBe("Media");
    expect(
      screen.getByText("No tags yet: this rule adds nothing."),
    ).toBeTruthy();
    const pane = screen.getByText("Files under it").closest("div")!;
    expect(within(pane).getByText("5 files")).toBeTruthy();

    // The folders that hold files, as a tree: the root open, the rest shut.
    const tree = within(screen.getByRole("tree", { name: "Pick a folder" }));
    const shown = () =>
      tree
        .getAllByRole("treeitem")
        .map((row) => row.getAttribute("aria-label"));
    expect(shown()).toEqual(["(the whole workspace)", "Trips"]);
    expect(
      tree.getByRole("treeitem", { name: "(the whole workspace)" }),
    ).toHaveProperty("ariaSelected", "true");
    // Opened, a folder shows what is under it, with how many files each holds.
    fireEvent.click(
      within(tree.getByRole("treeitem", { name: "Trips" })).getByRole(
        "button",
        {
          name: "Expand",
        },
      ),
    );
    expect(shown()).toEqual([
      "(the whole workspace)",
      "Trips",
      "Trips/2024",
      "Trips/2024b",
    ]);
    expect(
      tree.getByRole("treeitem", { name: "Trips/2024" }).textContent,
    ).toContain("2 files");
    // A search finds a folder wherever it is, and shows the way to it.
    fireEvent.change(screen.getByLabelText("Find a folder"), {
      target: { value: "day" },
    });
    expect(shown()).toEqual([
      "(the whole workspace)",
      "Trips",
      "Trips/2024",
      "Trips/2024/day1",
    ]);
    fireEvent.click(
      within(tree.getByRole("treeitem", { name: "Trips/2024/day1" })).getByText(
        "day1",
      ),
    );
    expect(within(pane).getByText("1 file")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Find a folder"), {
      target: { value: "" },
    });
    // Picked while searching, it stays in view once the search is cleared.
    expect(
      tree.getByRole("treeitem", { name: "Trips/2024/day1" }),
    ).toHaveProperty("ariaSelected", "true");
    fireEvent.click(
      within(tree.getByRole("treeitem", { name: "Trips/2024" })).getByText(
        "2024",
      ),
    );
    expect(within(pane).getByText("2 files")).toBeTruthy();

    const tags = screen.getByLabelText("+ Add tag (Enter)");
    fireEvent.change(tags, { target: { value: "Journey, 2024, journey" } });
    fireEvent.keyDown(tags, { key: "Enter" });
    expect((await lastSaved()).folders).toEqual([
      {
        id: expect.any(String) as string,
        workspaceId: "ws",
        folder: "Trips/2024",
        tags: ["Journey", "2024"],
        enabled: true,
      },
    ]);
    expect(screen.getByText("Media / Trips/2024")).toBeTruthy();

    // Its tags are the rule's to apply, not suggestions.
    fireEvent.click(screen.getByRole("tab", { name: /Suggestions/ }));
    expect(screen.queryByRole("checkbox", { name: "Journey" })).toBeNull();
  });

  it("takes a folder rule for any workspace, whichever has files on screen", async () => {
    // Every file here is in "ws"; the rule is for another workspace of the
    // library, and for one that is no longer in it.
    mocks.autoTagGet.mockResolvedValue({
      ...sampleConfig(),
      folders: [
        {
          id: "f1",
          workspaceId: "other",
          folder: "Scans",
          tags: ["Scan"],
          enabled: true,
        },
        {
          id: "f2",
          workspaceId: "gone",
          folder: "",
          tags: ["Old"],
          enabled: true,
        },
      ],
    });
    await renderScreen("Folders");
    fireEvent.click(
      await screen.findByRole("button", { name: /Other \/ Scans/ }),
    );
    // Named as the app names it, and nothing says it is out of reach.
    expect(screen.getByLabelText("Workspace").textContent).toBe("Other");
    expect(screen.getByText("No file is under this folder.")).toBeTruthy();
    expect(
      screen.getByText("No folder of this workspace holds a file."),
    ).toBeTruthy();

    // A workspace that was removed is said to be gone, not merely empty.
    fireEvent.click(screen.getByRole("button", { name: /^gone/ }));
    expect(
      screen.getByText("This workspace is not in the library any more."),
    ).toBeTruthy();
  });

  it("deletes keywords with the Delete key, one press each", async () => {
    mocks.autoTagGet.mockResolvedValue({
      ...sampleConfig(),
      keywords: [
        { id: "k1", terms: ["Yoga"], tags: ["Yoga"], mode: "word" },
        { id: "k2", terms: ["Harbor"], tags: ["Harbor"], mode: "word" },
        { id: "k3", terms: ["Trip"], tags: ["Trip"], mode: "word" },
      ],
    });
    await renderScreen("Keywords");
    const row = (name: RegExp) => screen.getByRole("button", { name });
    fireEvent.click(row(/^Harbor/));
    fireEvent.keyDown(row(/^Harbor/), { key: "Delete" });
    await waitFor(async () =>
      expect((await lastSaved()).keywords.map((k) => k.terms[0])).toEqual([
        "Yoga",
        "Trip",
      ]),
    );
    // The entry that took its place is selected and has the focus, so the
    // next press goes on from there — and at the end, back to the one before.
    await waitFor(() => expect(document.activeElement).toBe(row(/^Trip/)));
    expect(row(/^Trip/).getAttribute("aria-current")).toBe("true");
    fireEvent.keyDown(row(/^Trip/), { key: "Delete" });
    await waitFor(() => expect(document.activeElement).toBe(row(/^Yoga/)));
    await waitFor(async () =>
      expect((await lastSaved()).keywords.map((k) => k.terms[0])).toEqual([
        "Yoga",
      ]),
    );

    // In a field the key belongs to the text being edited.
    const term = screen.getByLabelText("+ Add term (Enter)");
    fireEvent.keyDown(term, { key: "Delete" });
    expect(row(/^Yoga/)).toBeTruthy();
  });

  it("applies a suggestion to the files that lack it, and takes the tag off again", async () => {
    mocks.autoTagFiles.mockResolvedValue(harborOnOne());
    await renderScreen("Suggestions");
    const row = screen
      .getByRole("checkbox", { name: "Harbor" })
      .closest("div")!;
    expect(within(row).getByText(/adds to existing tag/)).toBeTruthy();
    // One of its two files carries the tag already, from before.
    expect(
      within(row).getByRole("button", { name: "Remove from 1 file" }),
    ).toBeTruthy();
    fireEvent.click(within(row).getByRole("button", { name: "Apply" }));

    await waitFor(() => expect(mocks.autoTagApply).toHaveBeenCalledTimes(1));
    // File 3 already carries "harbor"; only file 4 is sent, with the existing spelling.
    expect(mocks.autoTagApply.mock.calls[0][0]).toEqual([
      { workspaceId: "ws", fileIds: [4], places: [NAMES[3]], tags: ["harbor"] },
    ]);
    // Nothing left to apply; what there is to do is take it off both.
    const remove = await within(row).findByRole("button", {
      name: "Remove from 2 files",
    });
    expect(within(row).queryByRole("button", { name: "Apply" })).toBeNull();

    // It goes by what the files carry, not by what was applied here: the file
    // tagged before the screen was opened loses the tag too, so it asks.
    fireEvent.click(remove);
    expect(mocks.autoTagEdit).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(mocks.autoTagEdit).toHaveBeenCalledWith(
        [{ workspaceId: "ws", fileIds: [3, 4], places: [NAMES[2], NAMES[3]] }],
        [],
        ["harbor"],
      ),
    );
    await within(row).findByRole("button", { name: "Apply" });
    expect(
      within(row).queryByRole("button", { name: /Remove from/ }),
    ).toBeNull();
    expect(screen.getByText("Removed “Harbor” from 2 files.")).toBeTruthy();
  });

  it("takes the tag off a file's copies with it, in its workspace only", async () => {
    // File 5 is a copy of file 3 under a name the candidate does not match,
    // and so is a file of another workspace: same content, its own database.
    const copies = harborOnOne();
    copies.files[4] = {
      ...copies.files[4],
      metaKey: copies.files[2].metaKey,
      tags: ["harbor"],
    };
    copies.files.push({
      workspaceId: "other",
      id: 9,
      name: "backup_001.mp4",
      folder: "",
      metaKey: copies.files[2].metaKey,
      tags: ["harbor"],
    });
    copies.total = copies.files.length;
    mocks.autoTagFiles.mockResolvedValue(copies);
    await renderScreen("Suggestions");
    const row = screen
      .getByRole("checkbox", { name: "Harbor" })
      .closest("div")!;
    fireEvent.click(
      within(row).getByRole("button", { name: "Remove from 1 file" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    // Only the file the candidate names is sent; main detaches by content.
    await waitFor(() =>
      expect(mocks.autoTagEdit).toHaveBeenCalledWith(
        [{ workspaceId: "ws", fileIds: [3], places: [NAMES[2]] }],
        [],
        ["harbor"],
      ),
    );
    await within(row).findByRole("button", { name: "Apply" });

    // With the tag gone, applying again reaches both of the candidate's files.
    fireEvent.click(within(row).getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(mocks.autoTagApply).toHaveBeenCalledTimes(1));
    expect(mocks.autoTagApply.mock.calls[0][0]).toEqual([
      {
        workspaceId: "ws",
        fileIds: [3, 4],
        places: [NAMES[2], NAMES[3]],
        tags: ["harbor"],
      },
    ]);
  });

  it("shows what the files carry when taking a tag off failed", async () => {
    mocks.autoTagEdit.mockRejectedValue(new Error("locked"));
    mocks.autoTagFiles.mockResolvedValue(harborOnOne());
    await renderScreen("Suggestions");
    const row = () =>
      screen.getByRole("checkbox", { name: "Harbor" }).closest("div")!;
    fireEvent.click(
      within(row()).getByRole("button", { name: "Remove from 1 file" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    // The list is read again rather than guessed at, and nothing is claimed.
    await reloaded(2);
    await within(row()).findByRole("button", { name: "Remove from 1 file" });
    expect(screen.queryByText(/^Removed/)).toBeNull();
  });

  it("reads the files again on request", async () => {
    await renderScreen("Suggestions");
    const tagged = harborOnOne();
    tagged.files[3].tags = ["harbor"];
    mocks.autoTagFiles.mockResolvedValue(tagged);
    fireEvent.click(
      screen.getByRole("button", { name: "Re-analyze all files" }),
    );
    // The list is drawn again once the rules have run over the new names.
    await waitFor(() =>
      within(
        screen.getByRole("checkbox", { name: "Harbor" }).closest("div")!,
      ).getByRole("button", { name: "Remove from 2 files" }),
    );
  });

  it("removes nothing when the question is declined", async () => {
    mocks.autoTagFiles.mockResolvedValue(harborOnOne());
    await renderScreen("Suggestions");
    const row = screen
      .getByRole("checkbox", { name: "Harbor" })
      .closest("div")!;
    fireEvent.click(
      within(row).getByRole("button", { name: "Remove from 1 file" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull(),
    );
    expect(mocks.autoTagEdit).not.toHaveBeenCalled();
  });

  it("does not call a suggestion applied when applying failed", async () => {
    mocks.autoTagApply.mockRejectedValue(new Error("disk full"));
    mocks.autoTagFiles.mockResolvedValue(harborOnOne());
    await renderScreen("Suggestions");
    const row = screen
      .getByRole("checkbox", { name: "Harbor" })
      .closest("div")!;
    fireEvent.click(within(row).getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(mocks.autoTagApply).toHaveBeenCalled());
    // The list is loaded again to show what the files really carry.
    await reloaded(2);
    // Still the one file that carried the tag before, not two.
    expect(
      await screen.findByRole("button", { name: "Remove from 1 file" }),
    ).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("reads the files again when some were no longer where they were read", async () => {
    // Main leaves out a file whose id now names another file, or that moved.
    mocks.autoTagApply.mockResolvedValue({
      files: 0,
      moved: 1,
      added: 0,
      undoId: null,
    });
    mocks.autoTagEdit.mockResolvedValue({
      files: 0,
      skipped: 1,
      moved: 1,
      added: 0,
      removed: 0,
    });
    mocks.autoTagFiles.mockResolvedValue(harborOnOne());
    await renderScreen("Suggestions");
    const row = () =>
      screen.getByRole("checkbox", { name: "Harbor" }).closest("div")!;
    fireEvent.click(within(row()).getByRole("button", { name: "Apply" }));
    await reloaded(2);

    fireEvent.click(
      await within(row()).findByRole("button", { name: /Remove from/ }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() => expect(mocks.autoTagEdit).toHaveBeenCalledTimes(1));
    await reloaded(3);
  });

  it("splits a write by how long its places run together", async () => {
    // Room for one of the two Harbor files' places a call, not both.
    mocks.placeChars = Math.max(NAMES[2].length, NAMES[3].length);
    try {
      await renderScreen("Suggestions");
      fireEvent.click(
        within(
          screen.getByRole("checkbox", { name: "Harbor" }).closest("div")!,
        ).getByRole("button", { name: "Add to keywords" }),
      );
      await waitFor(() => expect(mocks.autoTagApply).toHaveBeenCalledTimes(2));
      expect(mocks.autoTagApply.mock.calls.map(([a]) => a)).toEqual([
        [
          {
            workspaceId: "ws",
            fileIds: [3],
            places: [NAMES[2]],
            tags: ["Harbor"],
          },
        ],
        [
          {
            workspaceId: "ws",
            fileIds: [4],
            places: [NAMES[3]],
            tags: ["Harbor"],
          },
        ],
      ]);
    } finally {
      mocks.placeChars = null;
    }
  });

  it("leads with the dictionary for a word nothing produces yet", async () => {
    await renderScreen("Suggestions");
    // A frequent word: registering it is offered, ahead of a one-off apply.
    const word = screen
      .getByRole("checkbox", { name: "Harbor" })
      .closest("div")!;
    const buttons = within(word)
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(buttons.indexOf("Add to keywords")).toBeLessThan(
      buttons.indexOf("Apply"),
    );

    fireEvent.click(
      within(word).getByRole("button", { name: "Add to keywords" }),
    );
    await waitFor(() => expect(mocks.autoTagApply).toHaveBeenCalledTimes(1));
    expect(mocks.autoTagApply.mock.calls[0][0]).toEqual([
      {
        workspaceId: "ws",
        fileIds: [3, 4],
        places: [NAMES[2], NAMES[3]],
        tags: ["Harbor"],
      },
    ]);
    expect((await lastSaved()).keywords).toMatchObject([
      { terms: ["Harbor"], tags: ["Harbor"] },
    ]);
    // A keyword now, it is the Keywords tab's: no longer a suggestion.
    await waitFor(() =>
      expect(screen.queryByRole("checkbox", { name: "Harbor" })).toBeNull(),
    );
    expect(screen.getByText(/^Applied “Harbor”/)).toBeTruthy();
  });

  it("offers the keywords for a word they do not hold, tagged or not", async () => {
    // Every file with "Harbor" in its name carries the tag already — applied
    // once, earlier — but the keywords have no entry for it.
    const tagged = library();
    tagged.files[2].tags = ["trip", "Harbor"];
    tagged.files[3].tags = ["Harbor"];
    tagged.existingTags = ["trip", "harbor"];
    mocks.autoTagFiles.mockResolvedValue(tagged);
    await renderScreen("Suggestions");
    const row = screen
      .getByRole("checkbox", { name: "Harbor" })
      .closest("div")!;
    // On the files is what the files say; it is no claim about the keywords.
    expect(
      within(row).getByRole("button", { name: "Remove from 2 files" }),
    ).toBeTruthy();
    expect(within(row).queryByRole("button", { name: "Apply" })).toBeNull();

    // Adding the entry tags nothing: there is nothing left to tag.
    fireEvent.click(
      within(row).getByRole("button", { name: "Add to keywords" }),
    );
    // The entry joins the tag as the library spells it.
    expect((await lastSaved()).keywords).toMatchObject([
      { terms: ["Harbor"], tags: ["harbor"] },
    ]);
    expect(mocks.autoTagApply).not.toHaveBeenCalled();
    // The notice reports what happened: an entry added, no file tagged.
    expect(screen.getByText("Added 1 to keywords.")).toBeTruthy();
    expect(screen.queryByText(/^Applied “/)).toBeNull();
    await waitFor(() =>
      expect(screen.queryByRole("checkbox", { name: "Harbor" })).toBeNull(),
    );
  });

  it("offers a word again once its keyword entry is deleted", async () => {
    await renderScreen("Suggestions");
    const harbor = () =>
      screen.getByRole("checkbox", { name: "Harbor" }).closest("div")!;
    fireEvent.click(
      within(harbor()).getByRole("button", { name: "Add to keywords" }),
    );
    await waitFor(() =>
      expect(screen.queryByRole("checkbox", { name: "Harbor" })).toBeNull(),
    );

    // The entry is deleted where entries are managed…
    fireEvent.click(screen.getByRole("tab", { name: "Keywords" }));
    fireEvent.click(screen.getByRole("button", { name: /^Harbor/ }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(async () => expect((await lastSaved()).keywords).toEqual([]));

    // …and the word is a suggestion again: still on the files, so to be taken
    // off them, or registered once more.
    fireEvent.click(screen.getByRole("tab", { name: /Suggestions/ }));
    await screen.findByRole("checkbox", { name: "Harbor" });
    expect(
      within(harbor()).getByRole("button", { name: "Remove from 2 files" }),
    ).toBeTruthy();
    expect(
      within(harbor()).getByRole("button", { name: "Add to keywords" }),
    ).toBeTruthy();
  });

  it("searches the library for a candidate's word", async () => {
    const asked: string[][] = [];
    // The view each search was asked in: All, as the files were counted
    // across every workspace.
    const switchedFirst: unknown[][][] = [];
    const off = onSearchLibrary((tokens) => {
      switchedFirst.push([...mocks.workspaceSwitch.mock.calls]);
      asked.push(tokens);
    });
    await renderScreen("Suggestions");
    const row = screen
      .getByRole("checkbox", { name: "Harbor" })
      .closest("div")!;
    fireEvent.click(within(row).getByRole("button", { name: "View Files" }));
    await waitFor(() => expect(window.location.hash).toBe("#/"));
    off();

    // The word as found in the names, by the search box's own rules.
    expect(asked).toEqual([["Harbor"]]);
    expect(switchedFirst).toEqual([[["__all__"]]]);
  });

  it("still searches, saying so, when the view cannot be switched to All", async () => {
    const failed = vi.spyOn(toast, "error").mockImplementation(() => 0);
    mocks.workspaceSwitch.mockRejectedValue(new Error("gone"));
    const asked: string[][] = [];
    const off = onSearchLibrary((tokens) => asked.push(tokens));
    await renderScreen("Suggestions");
    const row = screen
      .getByRole("checkbox", { name: "Harbor" })
      .closest("div")!;
    fireEvent.click(within(row).getByRole("button", { name: "View Files" }));
    await waitFor(() => expect(window.location.hash).toBe("#/"));
    off();

    expect(asked).toEqual([["Harbor"]]);
    expect(failed).toHaveBeenCalledWith(
      "Could not switch to All; searching in the view shown",
      { description: "gone" },
    );
    failed.mockRestore();
  });

  it("searches in the view shown when it is All already", async () => {
    const asked: string[][] = [];
    const off = onSearchLibrary((tokens) => asked.push(tokens));
    const qc = createTestQueryClient();
    qc.setQueryData(["app_status"], { ready: true, workspaceId: "__all__" });
    await renderScreen("Suggestions", qc);
    const row = screen
      .getByRole("checkbox", { name: "Harbor" })
      .closest("div")!;
    fireEvent.click(within(row).getByRole("button", { name: "View Files" }));
    await waitFor(() => expect(window.location.hash).toBe("#/"));
    off();

    expect(asked).toEqual([["Harbor"]]);
    expect(mocks.workspaceSwitch).not.toHaveBeenCalled();
  });

  it("offers only what no condition produces", async () => {
    mocks.autoTagGet.mockResolvedValue({
      ...sampleConfig(),
      keywords: [{ id: "k1", terms: ["Yoga"], tags: ["Yoga"], mode: "word" }],
    });
    await renderScreen("Suggestions");
    // ABCD and Trip come from rules, Yoga from the keywords: theirs to apply,
    // on a scan or over the library. Harbor is nobody's yet.
    for (const name of ["ABCD", "Trip", "Yoga", "yoga"]) {
      expect(screen.queryByRole("checkbox", { name })).toBeNull();
    }
    expect(screen.getByRole("checkbox", { name: "Harbor" })).toBeTruthy();
    const filters = within(screen.getByRole("radiogroup", { name: "Filter" }));
    expect(
      filters.getAllByRole("radio").map((radio) => radio.textContent),
    ).toEqual(["All1", "Ignored0"]);
    // The count is in the toolbar, not on the tab: a badge there read as a
    // total rather than as what needs a decision.
    expect(screen.getByRole("tab", { name: /Suggestions/ }).textContent).toBe(
      "Suggestions",
    );
    expect(screen.getByText(/candidates \(1 open\)/)).toBeTruthy();
  });

  it("offers frequent words and remembers the ones dismissed", async () => {
    await renderScreen("Suggestions");
    // "Harbor" is in two names and no rule or keyword claims it.
    const row = screen
      .getByRole("checkbox", { name: "Harbor" })
      .closest("div")!;
    const open = screen.getByText(/candidates \(\d+ open\)/).textContent;
    fireEvent.click(within(row).getByRole("button", { name: "Ignore" }));
    expect((await lastSaved()).ignored).toEqual(["harbor"]);
    // Dismissed is out of the way: gone from the list and from its counts.
    expect(screen.queryByRole("checkbox", { name: "Harbor" })).toBeNull();
    expect(screen.getByText(/candidates \(\d+ open\)/).textContent).not.toBe(
      open,
    );

    // It is kept where the dismissed ones are, and can be brought back.
    fireEvent.click(screen.getByRole("radio", { name: /Ignored\s*1/ }));
    const ignored = screen
      .getByRole("checkbox", { name: "Harbor" })
      .closest("div")!;
    // Its row's and the heading's.
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    fireEvent.click(within(ignored).getByRole("button", { name: "Undo" }));
    await waitFor(async () => expect((await lastSaved()).ignored).toEqual([]));
    expect(screen.queryByRole("checkbox", { name: "Harbor" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /^All/ }));
    expect(screen.getByRole("checkbox", { name: "Harbor" })).toBeTruthy();
  });

  it("narrows to the candidates with files still to tag", async () => {
    // "Harbor" is on both of its files already — applied once, not a keyword
    // — while the other candidates have files that lack their tag.
    const tagged = library();
    tagged.files[2].tags = ["trip", "Harbor"];
    tagged.files[3].tags = ["Harbor"];
    tagged.existingTags = ["trip", "Harbor"];
    mocks.autoTagFiles.mockResolvedValue(tagged);
    await renderScreen("Suggestions");
    // Listed all the same: the keywords do not hold it.
    expect(screen.getByRole("checkbox", { name: "Harbor" })).toBeTruthy();

    const applied = within(
      screen.getByRole("radiogroup", { name: "Tags on files" }),
    );
    fireEvent.click(applied.getByRole("radio", { name: "Not applied" }));
    expect(screen.queryByRole("checkbox", { name: "Harbor" })).toBeNull();
    expect(screen.getByRole("checkbox", { name: "yoga" })).toBeTruthy();

    // And comes off again.
    fireEvent.click(applied.getByRole("radio", { name: "Any" }));
    expect(screen.getByRole("checkbox", { name: "Harbor" })).toBeTruthy();
  });

  it("narrows to the candidates on files, and takes several off at once", async () => {
    // "Harbor" is on both of its files and "yoga" on one of its two; a third
    // word, on none, is kept out of the way.
    const tagged = library();
    tagged.files[0].tags = ["yoga"];
    tagged.files[1].name = "ABCD-124 Evening yoga stretch fog.mp4";
    tagged.files[2].tags = ["trip", "Harbor"];
    tagged.files[3].tags = ["Harbor"];
    tagged.files[4].name = "IMG-2041 fog.jpg";
    tagged.existingTags = ["trip", "Harbor", "yoga"];
    mocks.autoTagFiles.mockResolvedValue(tagged);
    await renderScreen("Suggestions");
    const applied = within(
      screen.getByRole("radiogroup", { name: "Tags on files" }),
    );
    fireEvent.click(applied.getByRole("radio", { name: "Applied" }));
    expect(screen.getByRole("checkbox", { name: "Harbor" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "yoga" })).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "fog" })).toBeNull();
    // One of the three at a time.
    expect(applied.getByRole("radio", { name: "Not applied" })).toHaveProperty(
      "ariaChecked",
      "false",
    );

    fireEvent.click(screen.getByRole("checkbox", { name: "Select all" }));
    const bar = screen.getByText(/2 selected/).closest("div")!;
    fireEvent.click(
      within(bar).getByRole("button", { name: "Remove from 3 files" }),
    );
    // Asked about once for all of them, with what it comes to.
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Remove 2 tags?")).toBeTruthy();
    expect(mocks.autoTagEdit).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(mocks.autoTagEdit).toHaveBeenCalledTimes(2));
    expect(mocks.autoTagEdit).toHaveBeenCalledWith(
      [{ workspaceId: "ws", fileIds: [3, 4], places: [NAMES[2], NAMES[3]] }],
      [],
      ["Harbor"],
    );
    expect(mocks.autoTagEdit).toHaveBeenCalledWith(
      [{ workspaceId: "ws", fileIds: [1], places: [NAMES[0]] }],
      [],
      ["yoga"],
    );
    await screen.findByText("Removed 2 tags from 3 files.");
    // Nothing is on files any more: the narrowed list is empty.
    expect(screen.queryByRole("checkbox", { name: "Harbor" })).toBeNull();
    expect(screen.queryByText(/selected/)).toBeNull();
  });

  it("brings several dismissed candidates back at once", async () => {
    mocks.autoTagGet.mockResolvedValue({
      ...sampleConfig(),
      ignored: ["harbor", "yoga", "fog"],
    });
    const fog = library();
    fog.files[1].name = "ABCD-124 Evening yoga stretch fog.mp4";
    fog.files[4].name = "IMG-2041 fog.jpg";
    mocks.autoTagFiles.mockResolvedValue(fog);
    await renderScreen("Suggestions");
    fireEvent.click(screen.getByRole("radio", { name: /Ignored\s*3/ }));
    // Among the dismissed, a row's checkbox picks it to be brought back.
    fireEvent.click(screen.getByRole("checkbox", { name: "Harbor" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "yoga" }));
    const bar = screen.getByText("2 selected").closest("div")!;
    // Nothing here applies or ignores: there is only the way back.
    expect(within(bar).queryByRole("button", { name: /Apply/ })).toBeNull();
    fireEvent.click(within(bar).getByRole("button", { name: "Undo" }));
    await waitFor(async () =>
      expect((await lastSaved()).ignored).toEqual(["fog"]),
    );
    expect(screen.queryByRole("checkbox", { name: "Harbor" })).toBeNull();
    expect(screen.getByRole("checkbox", { name: "fog" })).toBeTruthy();
    expect(screen.queryByText(/selected/)).toBeNull();

    // The heading's checkbox takes all that are left.
    fireEvent.click(screen.getByRole("checkbox", { name: "Select all" }));
    fireEvent.click(
      within(screen.getByText("1 selected").closest("div")!).getByRole(
        "button",
        { name: "Undo" },
      ),
    );
    await waitFor(async () => expect((await lastSaved()).ignored).toEqual([]));
  });

  it("pages through a list too long to draw at once, and starts over when it is filtered", async () => {
    // 250 words, each in two files: more candidates than one page holds.
    const letter = (n: number) => String.fromCharCode(97 + (n % 26));
    const wordAt = (n: number) =>
      `kite${letter(Math.floor(n / 26))}${letter(n)}`;
    const big = library();
    big.files = Array.from({ length: 500 }, (_, i) => ({
      workspaceId: "ws",
      id: i + 1,
      name: `${wordAt(Math.floor(i / 2))} clip.mp4`,
      folder: "",
      metaKey: `k${i}`,
      tags: [],
    }));
    big.total = big.files.length;
    mocks.autoTagFiles.mockResolvedValue(big);
    await renderScreen("Suggestions");
    const pager = await screen.findByRole("navigation", { name: "Pages" });
    const total = within(pager).getByText(/^1–200 of \d+$/).textContent;
    const count = Number(total?.split(" of ")[1]);
    expect(count).toBeGreaterThan(200);
    // A page of rows, plus the heading's.
    expect(screen.getAllByRole("checkbox").length).toBeLessThanOrEqual(201);
    expect(
      within(pager).getByRole("button", { name: "Previous" }),
    ).toHaveProperty("disabled", true);

    fireEvent.click(within(pager).getByRole("button", { name: "Next" }));
    expect(
      within(pager).getByText(`201–${Math.min(400, count)} of ${count}`),
    ).toBeTruthy();
    // The last page is the end of it.
    fireEvent.click(within(pager).getByRole("button", { name: "Next" }));
    expect(within(pager).getByRole("button", { name: "Next" })).toHaveProperty(
      "disabled",
      true,
    );

    // Another filter is another list: back to its first page.
    fireEvent.click(screen.getByRole("radio", { name: "Not applied" }));
    expect(screen.getByText(/^1–200 of \d+$/)).toBeTruthy();
  });

  it("runs a rule removed and added again", async () => {
    await renderScreen();
    const add = () =>
      fireEvent.click(
        screen.getByRole("button", { name: "+ Add a regex rule" }),
      );
    // A new rule is run; removed, and added again the same, it is run again
    // rather than left waiting on a run that already came back.
    add();
    expect(screen.getByText("0 of 5 would be tagged")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete rule" }));
    add();
    expect(screen.getByText("0 of 5 would be tagged")).toBeTruthy();
    expect(screen.queryByText("testing…")).toBeNull();
  });

  describe("with a rule that hangs", () => {
    const HANGS = "(a+)+$";
    beforeEach(() =>
      vi.stubGlobal(
        "Worker",
        fakeRuleWorker((rule) => rule.pattern === HANGS),
      ),
    );

    it("gives up on a rule that hangs, and keeps the screen and the others going", async () => {
      const config = sampleConfig();
      mocks.autoTagGet.mockResolvedValue({
        ...config,
        // In the middle of the list: the rules after it run all the same.
        rules: [
          config.rules[0],
          {
            ...config.rules[0],
            id: "slow",
            name: "Slow",
            kind: "regex",
            pattern: HANGS,
          },
          ...config.rules.slice(1),
        ],
      });
      await renderScreen();
      const slow = await screen.findByRole("button", { name: /Slow/ });
      await within(slow).findByText("too slow", undefined, { timeout: 2000 });
      // The rules before it and after it were run.
      expect(screen.getByText("2 of 5 would be tagged")).toBeTruthy();
      const square = screen.getByRole("button", { name: /Square brackets/ });
      expect(within(square).getByText("2 files")).toBeTruthy();
      fireEvent.click(slow);
      expect(screen.getByRole("alert").textContent).toContain("took too long");
      // And the suggestions do not wait on it.
      fireEvent.click(screen.getByRole("tab", { name: /Suggestions/ }));
      expect(
        await screen.findByRole("checkbox", { name: "Harbor" }),
      ).toBeTruthy();
    });
  });

  describe("coming back to the screen", () => {
    /** Open the screen, as the route does each time it is entered. */
    async function open() {
      const view = renderWithProviders(<AutoTag />, { route: "/auto-tag" });
      await screen.findByRole("tablist");
      await waitFor(() => expect(screen.queryByText("Loading…")).toBeNull());
      return view;
    }

    it("remembers what was selected and filtered on each tab", async () => {
      mocks.autoTagGet.mockResolvedValue({
        ...sampleConfig(),
        keywords: [
          { id: "k1", terms: ["Yoga"], tags: ["Yoga"], mode: "word" },
          { id: "k2", terms: ["Harbor"], tags: ["Harbor"], mode: "word" },
        ],
      });
      const first = await open();
      // Regex: a rule other than the first. Keywords: likewise an entry.
      fireEvent.click(screen.getByRole("button", { name: /Square brackets/ }));
      fireEvent.click(screen.getByRole("tab", { name: "Keywords" }));
      fireEvent.click(screen.getByRole("button", { name: /^Harbor/ }));
      // Suggestions: a filter.
      fireEvent.click(screen.getByRole("tab", { name: /Suggestions/ }));
      fireEvent.click(screen.getByRole("radio", { name: /Ignored/ }));
      first.unmount();

      await open();
      // The tab it was left on, with its filter.
      expect(screen.getByRole("tab", { name: /Suggestions/ })).toHaveProperty(
        "ariaSelected",
        "true",
      );
      expect(screen.getByRole("radio", { name: /Ignored/ })).toHaveProperty(
        "ariaChecked",
        "true",
      );
      // And each of the others, what was selected on it.
      const current = (name: RegExp) =>
        screen.getByRole("button", { name }).getAttribute("aria-current");
      fireEvent.click(screen.getByRole("tab", { name: "Keywords" }));
      expect(current(/^Harbor/)).toBe("true");
      expect(current(/^Yoga/)).toBe("false");
      fireEvent.click(screen.getByRole("tab", { name: "Regex" }));
      expect(current(/Square brackets/)).toBe("true");
      expect(screen.getByText("2 of 5 would be tagged")).toBeTruthy();
    });
  });
});

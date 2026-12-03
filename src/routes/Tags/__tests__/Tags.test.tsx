import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";
import { MAX_TAG_NAME } from "@shared/tags";
import Tags from "@/routes/Tags";
import { defaultAppStatus, defaultWorkspacesList } from "@/test/fixtures";
import { renderWithProviders } from "@/test/renderWithProviders";
import type {
  AppStatus,
  TagList,
  TagRef,
  TagSummary,
  WorkspacesList,
} from "@/ipc/types";

const mocks = vi.hoisted(() => ({
  appStatus: vi.fn<() => Promise<AppStatus>>(),
  workspacesList: vi.fn<() => Promise<WorkspacesList>>(),
  tagsListAll: vi.fn<(opts?: { allWorkspaces: boolean }) => Promise<TagList>>(),
  tagRename:
    vi.fn<
      (
        from: TagRef,
        to: string,
      ) => Promise<{ merged: boolean; affectedFiles: number }>
    >(),
  tagMerge:
    vi.fn<
      (from: TagRef[], into: TagRef) => Promise<{ affectedFiles: number }>
    >(),
  tagDelete:
    vi.fn<
      (
        tags: TagRef[],
      ) => Promise<{ removedTags: number; affectedFiles: number }>
    >(),
}));

vi.mock("@/ipc/client", () => ({
  api: {
    appStatus: () => mocks.appStatus(),
    workspacesList: () => mocks.workspacesList(),
    tagsListAll: (opts?: { allWorkspaces: boolean }) => mocks.tagsListAll(opts),
    tagRename: (from: TagRef, to: string) => mocks.tagRename(from, to),
    tagMerge: (from: TagRef[], into: TagRef) => mocks.tagMerge(from, into),
    tagDelete: (tags: TagRef[]) => mocks.tagDelete(tags),
  },
}));

function tag(
  namespace: string,
  name: string,
  fileCount: number,
  source = namespace ? "auto-meta" : "manual",
): TagSummary {
  return {
    namespace,
    name,
    qualified: namespace ? `${namespace}:${name}` : name,
    fileCount,
    bySource: [{ source, count: fileCount }],
    pipelineOwned: namespace !== "",
    workspaceIds: ["ws"],
  };
}

const CATALOG: TagList = {
  tags: [
    tag("", "beach", 12),
    tag("", "holiday", 5),
    tag("", "sunset", 3),
    tag("res", "4k", 40),
  ],
  truncated: false,
};

function TagsRoute() {
  return (
    <Routes>
      <Route path="/" element={<div data-testid="home" />} />
      <Route path="/tags" element={<Tags />} />
    </Routes>
  );
}

function render() {
  return renderWithProviders(<TagsRoute />, { route: "/tags" });
}

describe("Tags screen", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mocks.appStatus.mockResolvedValue(defaultAppStatus);
    mocks.workspacesList.mockResolvedValue(defaultWorkspacesList);
    mocks.tagsListAll.mockResolvedValue(CATALOG);
    mocks.tagRename.mockResolvedValue({ merged: false, affectedFiles: 1 });
    mocks.tagMerge.mockResolvedValue({ affectedFiles: 1 });
    mocks.tagDelete.mockResolvedValue({ removedTags: 1, affectedFiles: 1 });
  });

  it("groups manual tags before generated ones and shows counts", async () => {
    render();
    expect(await screen.findByText("Manual tags")).toBeTruthy();
    expect(screen.getByText("Resolution")).toBeTruthy();
    expect(screen.getByText("12 files")).toBeTruthy();
    // 12 + 5 + 3 + 40 assignments, not files: a file can carry several tags.
    expect(screen.getByText("4 tags / 60 assignments")).toBeTruthy();
  });

  it("offers no edit affordance on a pipeline-owned tag", async () => {
    render();
    await screen.findByText("Manual tags");
    // One rename/delete pair per manual tag, none for the generated one.
    expect(screen.getAllByLabelText("Rename")).toHaveLength(3);
    expect(screen.getAllByLabelText("Delete")).toHaveLength(3);
    expect(screen.getByText("Read-only", { exact: false })).toBeTruthy();
    // Selection is limited to editable rows too.
    expect(screen.getAllByRole("checkbox")).toHaveLength(3);
  });

  it("offers no rename, merge, delete or selection while a paired PC's workspace is open", async () => {
    mocks.appStatus.mockResolvedValue({
      ...defaultAppStatus,
      workspaceId: "remote:0b6c8f9e-1d2a-4c3b-8e7f-9a0b1c2d3e4f:a1b2c3d4",
      remote: {
        peerId: "0b6c8f9e-1d2a-4c3b-8e7f-9a0b1c2d3e4f",
        host: "study-pc",
        workspace: "Movies",
        status: "online",
        shared: true,
      },
    });
    render();
    // The host's tags are listed as ever.
    expect(await screen.findByText("beach")).toBeTruthy();
    expect(screen.queryByLabelText("Rename")).toBeNull();
    expect(screen.queryByLabelText("Delete")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Merge" })).toBeNull();
    // Only the workspace's own catalog: the library-wide one serves edits.
    expect(mocks.tagsListAll).not.toHaveBeenCalledWith({
      allWorkspaces: true,
    });
  });

  it("narrows the list with the filter box and reports no match", async () => {
    render();
    // Wait for the catalog: typing while it is still loading would only prove
    // that the empty state renders.
    await screen.findByText("Manual tags");
    const box = screen.getByLabelText("Filter tags");
    fireEvent.change(box, { target: { value: "holi" } });
    await waitFor(() => expect(screen.queryByText("beach")).toBeNull());
    expect(screen.getByText("holiday")).toBeTruthy();

    fireEvent.change(box, { target: { value: "zzz" } });
    expect(await screen.findByText("No matching tags.")).toBeTruthy();
  });

  it("shows a load error with a retry instead of the empty state", async () => {
    mocks.tagsListAll.mockRejectedValue(new Error("db locked"));
    render();
    expect(
      await screen.findByText("Could not load tags. Please try again."),
    ).toBeTruthy();
    expect(screen.queryByText("No tags yet.")).toBeNull();

    mocks.tagsListAll.mockResolvedValue(CATALOG);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Manual tags")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("persists the sort choice", async () => {
    render();
    fireEvent.click(await screen.findByText("By name"));
    await waitFor(() =>
      expect(localStorage.getItem("meguri.tags.sort")).toBe("name"),
    );
  });

  it("toggles the modal size and persists it", async () => {
    render();
    fireEvent.click(await screen.findByLabelText("Enlarge modal"));
    expect(screen.getByLabelText("Shrink modal")).toBeTruthy();
    expect(localStorage.getItem("meguri.tags.modalSize")).toBe("large");
  });

  it("renames a tag to a name that is free", async () => {
    render();
    await screen.findByText("Manual tags");
    fireEvent.click(screen.getAllByLabelText("Rename")[0]);

    const input = await screen.findByLabelText("New tag name");
    fireEvent.change(input, { target: { value: "shore" } });
    fireEvent.click(screen.getByText("Rename", { selector: "button" }));

    await waitFor(() =>
      expect(mocks.tagRename).toHaveBeenCalledWith(
        { namespace: "", name: "beach" },
        "shore",
      ),
    );
    expect(mocks.tagMerge).not.toHaveBeenCalled();
  });

  it("escalates a colliding rename to a merge after confirmation", async () => {
    render();
    await screen.findByText("Manual tags");
    fireEvent.click(screen.getAllByLabelText("Rename")[0]);

    const input = await screen.findByLabelText("New tag name");
    fireEvent.change(input, { target: { value: "holiday" } });
    // The submit button switches to the merge wording once a collision is detected.
    fireEvent.click(screen.getByText("Merge", { selector: "button" }));
    fireEvent.click(await screen.findByText("Merge", { selector: "button" }));

    // As a rename into the taken name: main merges it in each workspace.
    await waitFor(() =>
      expect(mocks.tagRename).toHaveBeenCalledWith(
        { namespace: "", name: "beach" },
        "holiday",
      ),
    );
    expect(mocks.tagMerge).not.toHaveBeenCalled();
  });

  it("asks before a rename into a name only another workspace holds", async () => {
    mocks.tagsListAll.mockImplementation((opts) =>
      Promise.resolve(
        opts?.allWorkspaces
          ? {
              tags: [...CATALOG.tags, tag("", "shore", 2)],
              truncated: false,
            }
          : CATALOG,
      ),
    );
    render();
    await screen.findByText("Manual tags");
    fireEvent.click(screen.getAllByLabelText("Rename")[0]);

    const input = await screen.findByLabelText("New tag name");
    fireEvent.change(input, { target: { value: "shore" } });
    // The rename would merge into the other workspace's tag: the merge wording.
    expect(
      await screen.findByText("Merge", { selector: "button" }),
    ).toBeTruthy();
  });

  it("treats a name in another case as the tag it means", async () => {
    render();
    await screen.findByText("Manual tags");
    fireEvent.click(screen.getAllByLabelText("Rename")[0]);

    const input = await screen.findByLabelText("New tag name");
    fireEvent.change(input, { target: { value: "HOLIDAY" } });
    fireEvent.click(screen.getByText("Merge", { selector: "button" }));
    fireEvent.click(await screen.findByText("Merge", { selector: "button" }));

    // Into the tag as it is spelled, not as typed.
    // As a rename into the taken name: main merges it in each workspace.
    await waitFor(() =>
      expect(mocks.tagRename).toHaveBeenCalledWith(
        { namespace: "", name: "beach" },
        "holiday",
      ),
    );
    expect(mocks.tagMerge).not.toHaveBeenCalled();
  });

  it("only respells a tag renamed to itself in another case", async () => {
    render();
    await screen.findByText("Manual tags");
    fireEvent.click(screen.getAllByLabelText("Rename")[0]);

    const input = await screen.findByLabelText("New tag name");
    fireEvent.change(input, { target: { value: "Beach" } });
    fireEvent.click(screen.getByText("Rename", { selector: "button" }));

    await waitFor(() =>
      expect(mocks.tagRename).toHaveBeenCalledWith(
        { namespace: "", name: "beach" },
        "Beach",
      ),
    );
    expect(mocks.tagMerge).not.toHaveBeenCalled();
  });

  it("offers no merge for an unchanged name beside another spelling", async () => {
    // A library from before the rule holds both; neither collides with itself.
    mocks.tagsListAll.mockResolvedValue({
      tags: [tag("", "Trip", 2), tag("", "trip", 1)],
      truncated: false,
    });
    render();
    await screen.findByText("Manual tags");
    fireEvent.click(screen.getAllByLabelText("Rename")[0]);
    await screen.findByLabelText("New tag name");
    expect(screen.queryByText("Merge", { selector: "button" })).toBeNull();
    expect(screen.getByText("Rename", { selector: "button" })).toBeTruthy();
  });

  it("refuses an over-long name in the form instead of at the IPC layer", async () => {
    render();
    await screen.findByText("Manual tags");
    fireEvent.click(screen.getAllByLabelText("Rename")[0]);

    const input =
      await screen.findByLabelText<HTMLInputElement>("New tag name");
    // The field caps typing; the guard behind it is what a value arriving any
    // other way hits, since the IPC rejection is a raw Zod message in a toast.
    expect(input.maxLength).toBe(MAX_TAG_NAME);
    fireEvent.change(input, {
      target: { value: "x".repeat(MAX_TAG_NAME + 1) },
    });

    expect(
      await screen.findByText(
        `A tag name can be at most ${MAX_TAG_NAME} characters.`,
      ),
    ).toBeTruthy();
    expect(
      screen
        .getByText("Rename", { selector: "button" })
        .hasAttribute("disabled"),
    ).toBe(true);
    expect(mocks.tagRename).not.toHaveBeenCalled();
  });

  it("rejects a rename that would impersonate a generated namespace", async () => {
    render();
    await screen.findByText("Manual tags");
    fireEvent.click(screen.getAllByLabelText("Rename")[0]);

    const input = await screen.findByLabelText("New tag name");
    fireEvent.change(input, { target: { value: "res:8k" } });

    expect(await screen.findByText(/^"res:" is reserved/)).toBeTruthy();
    expect(
      screen
        .getByText("Rename", { selector: "button" })
        .hasAttribute("disabled"),
    ).toBe(true);

    // The search directive is reserved too, and the message has to name it: the
    // display-only name parser reads "tag:foo" as a plain name, so asking it
    // for the prefix used to print a bare colon.
    fireEvent.change(input, { target: { value: "tag:foo" } });
    expect(await screen.findByText(/^"tag:" is reserved/)).toBeTruthy();
  });

  it("deletes a tag after confirmation", async () => {
    render();
    await screen.findByText("Manual tags");
    fireEvent.click(screen.getAllByLabelText("Delete")[0]);
    // ConfirmDialog's destructive button.
    fireEvent.click(await screen.findByText("Delete", { selector: "button" }));

    await waitFor(() =>
      expect(mocks.tagDelete).toHaveBeenCalledWith([
        { namespace: "", name: "beach" },
      ]),
    );
  });

  it("asks about the files of every workspace, which the delete reaches", async () => {
    mocks.tagsListAll.mockImplementation((opts) =>
      Promise.resolve(
        opts?.allWorkspaces
          ? { tags: [tag("", "beach", 30)], truncated: false }
          : CATALOG,
      ),
    );
    render();
    await screen.findByText("Manual tags");
    fireEvent.click(screen.getAllByLabelText("Delete")[0]);
    expect(
      await screen.findByText(
        'Remove the tag "beach" from 30 files across all workspaces. Continue?',
      ),
    ).toBeTruthy();
  });

  it("merges the selected tags into the chosen target", async () => {
    render();
    await screen.findByText("Manual tags");
    const boxes = screen.getAllByRole("checkbox");
    fireEvent.click(boxes[0]);
    fireEvent.click(boxes[1]);

    // The toolbar's Merge opens the dialog; the dialog's Merge submits it.
    await screen.findByText("2 selected");
    fireEvent.click(screen.getByText("Merge", { selector: "button" }));

    const dialog = (await screen.findByText("Merge tags")).closest<HTMLElement>(
      '[role="dialog"]',
    )!;
    // The default target is the tag with the most files ("beach", 12).
    fireEvent.click(within(dialog).getByText("Merge", { selector: "button" }));
    await waitFor(() =>
      expect(mocks.tagMerge).toHaveBeenCalledWith(
        [{ namespace: "", name: "holiday" }],
        { namespace: "", name: "beach" },
      ),
    );
  });

  it("keeps each memoized row's box in step with the selection and a pending action", async () => {
    let finish!: () => void;
    mocks.tagMerge.mockReturnValue(
      new Promise((resolve) => {
        finish = () => resolve({ affectedFiles: 1 });
      }),
    );
    render();
    await screen.findByText("Manual tags");
    const boxes = () => screen.getAllByRole<HTMLInputElement>("checkbox");
    fireEvent.click(boxes()[0]);
    fireEvent.click(boxes()[1]);
    expect(boxes().map((b) => b.checked)).toEqual([true, true, false]);

    await screen.findByText("2 selected");
    fireEvent.click(screen.getByText("Merge", { selector: "button" }));
    const dialog = (await screen.findByText("Merge tags")).closest<HTMLElement>(
      '[role="dialog"]',
    )!;
    fireEvent.click(within(dialog).getByText("Merge", { selector: "button" }));

    // Blocked while the merge runs, then cleared once it lands.
    await waitFor(() => expect(boxes().every((b) => b.disabled)).toBe(true));
    finish();
    await waitFor(() =>
      expect(boxes().map((b) => [b.checked, b.disabled])).toEqual(
        boxes().map(() => [false, false]),
      ),
    );
  });

  it("applies the tag as a filter and returns to the library", async () => {
    const seen: string[][] = [];
    const onEvent = (e: Event) =>
      seen.push((e as CustomEvent<string[]>).detail);
    window.addEventListener("meguri:apply-tag-filter", onEvent);
    try {
      render();
      fireEvent.click(await screen.findByText("beach"));
      await waitFor(() => expect(screen.getByTestId("home")).toBeTruthy());
      expect(seen).toEqual([["tag:beach"]]);
    } finally {
      window.removeEventListener("meguri:apply-tag-filter", onEvent);
    }
  });

  it("keeps the screen open when Escape dismisses a nested dialog", async () => {
    render();
    await screen.findByText("Manual tags");

    // Radix dialog (rename).
    fireEvent.click(screen.getAllByLabelText("Rename")[0]);
    await screen.findByLabelText("New tag name");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByLabelText("New tag name")).toBeNull(),
    );
    expect(screen.getByText("Manual tags")).toBeTruthy();

    // ConfirmDialog (delete) — a different layer with its own key handling.
    fireEvent.click(screen.getAllByLabelText("Delete")[0]);
    await screen.findByText("Delete", { selector: "button" });
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(mocks.tagDelete).not.toHaveBeenCalled());
    expect(screen.getByText("Manual tags")).toBeTruthy();
    expect(screen.queryByTestId("home")).toBeNull();
  });

  it("shows the empty state when there are no tags", async () => {
    mocks.tagsListAll.mockResolvedValue({ tags: [], truncated: false });
    render();
    expect(await screen.findByText("No tags yet.")).toBeTruthy();
  });

  it("warns when the catalog was truncated", async () => {
    mocks.tagsListAll.mockResolvedValue({ ...CATALOG, truncated: true });
    render();
    expect(await screen.findByText(/showing the top 2,000/)).toBeTruthy();
  });
});

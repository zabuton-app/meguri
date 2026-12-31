import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router";
import Duplicates from "@/routes/Duplicates";
import {
  defaultAppStatus,
  defaultWorkspacesList,
  sampleFileRow,
} from "@/test/fixtures";
import { renderWithProviders } from "@/test/renderWithProviders";
import type {
  AppStatus,
  DuplicatesResult,
  FileRow,
  WorkspacesList,
} from "@/ipc/types";

const mocks = vi.hoisted(() => ({
  appStatus: vi.fn<() => Promise<AppStatus>>(),
  workspacesList: vi.fn<() => Promise<WorkspacesList>>(),
  duplicatesList: vi.fn<() => Promise<DuplicatesResult>>(),
  openFolder: vi.fn<(id: number, ws: string) => Promise<void>>(),
  copyFilePath: vi.fn<(id: number, ws: string) => Promise<void>>(),
}));

vi.mock("@/ipc/client", () => ({
  api: {
    appStatus: () => mocks.appStatus(),
    workspacesList: () => mocks.workspacesList(),
    peersGet: async () => ({
      enabled: false,
      encrypted: false,
      thisName: "",
      peers: [],
    }),
    duplicatesList: () => mocks.duplicatesList(),
    openFolder: (id: number, ws: string) => mocks.openFolder(id, ws),
    copyFilePath: (id: number, ws: string) => mocks.copyFilePath(id, ws),
  },
  events: { onPeersChanged: () => () => {} },
}));

function file(id: number, relPath: string, patch: Partial<FileRow> = {}) {
  return { ...sampleFileRow, id, relPath, ...patch };
}

const result: DuplicatesResult = {
  groups: [
    {
      contentHash: "aaaaaaaa1111",
      size: 2_000_000,
      files: [
        file(1, "Videos/kyoto/trip.mp4", { addedAt: 1_700_000_000 }),
        file(2, "Downloads/trip (1).mp4", { addedAt: 1_700_100_000 }),
      ],
    },
    {
      contentHash: "bbbbbbbb2222",
      size: 1_000_000,
      files: [
        file(3, "Photos/a/beach.jpg", { kind: "image" }),
        file(4, "Photos/b/beach.jpg", { kind: "image" }),
      ],
    },
  ],
  fileCount: 4,
  truncated: false,
};

function DuplicatesRoute() {
  return (
    <Routes>
      <Route path="/" element={<div data-testid="home" />} />
      <Route path="/duplicates" element={<Duplicates />} />
    </Routes>
  );
}

function detail() {
  return within(screen.getByRole("region", { name: "Group details" }));
}

describe("Duplicates", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.appStatus.mockResolvedValue(defaultAppStatus);
    mocks.workspacesList.mockResolvedValue(defaultWorkspacesList);
    mocks.duplicatesList.mockResolvedValue(result);
    mocks.openFolder.mockResolvedValue(undefined);
    mocks.copyFilePath.mockResolvedValue(undefined);
  });

  it("shows the first group's copies with their differences highlighted", async () => {
    renderWithProviders(<DuplicatesRoute />, { route: "/duplicates" });
    expect(await screen.findByText("2 groups")).toBeTruthy();
    expect(screen.getByText("4 files")).toBeTruthy();
    expect(detail().getByRole("heading", { name: "trip.mp4" })).toBeTruthy();
    // The folders differ entirely; of the names only " (1)" does.
    expect(detail().getByText("Videos/kyoto/")).toBeTruthy();
    expect(detail().getByText("(1)")).toBeTruthy();
    // The copy indexed first carries the badge.
    expect(detail().getAllByText("Oldest")).toHaveLength(1);
  });

  it("selects a group from the list", async () => {
    renderWithProviders(<DuplicatesRoute />, { route: "/duplicates" });
    fireEvent.click(await screen.findByRole("button", { name: /beach\.jpg/ }));
    expect(detail().getByRole("heading", { name: "beach.jpg" })).toBeTruthy();
    expect(detail().getByText("a/")).toBeTruthy();
    // Same added time on both copies: no single oldest one.
    expect(detail().queryByText("Oldest")).toBeNull();
  });

  it("narrows the list by kind and falls back to a visible group", async () => {
    renderWithProviders(<DuplicatesRoute />, { route: "/duplicates" });
    await screen.findByText("2 groups");
    fireEvent.click(screen.getByRole("radio", { name: "Image" }));
    expect(screen.queryByRole("button", { name: /trip\.mp4/ })).toBeNull();
    expect(detail().getByRole("heading", { name: "beach.jpg" })).toBeTruthy();
  });

  it("keeps the fallback selected after the filter is cleared", async () => {
    renderWithProviders(<DuplicatesRoute />, { route: "/duplicates" });
    fireEvent.click(await screen.findByRole("button", { name: /trip\.mp4/ }));
    // Hiding the selected video group falls back to the image group…
    fireEvent.click(screen.getByRole("radio", { name: "Image" }));
    expect(detail().getByRole("heading", { name: "beach.jpg" })).toBeTruthy();
    // …which stays selected once every group is listed again.
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    expect(detail().getByRole("heading", { name: "beach.jpg" })).toBeTruthy();
  });

  it("clears both filters from the no-match state and keeps the selected sort", async () => {
    mocks.duplicatesList.mockResolvedValue({
      ...result,
      groups: [
        result.groups[0],
        {
          ...result.groups[1],
          files: result.groups[1].files.map((f) => ({
            ...f,
            addedAt: 1_800_000_000,
          })),
        },
      ],
    });
    renderWithProviders(<DuplicatesRoute />, { route: "/duplicates" });
    await screen.findByText("2 groups");
    fireEvent.pointerDown(screen.getByRole("combobox", { name: "Sort by" }), {
      button: 0,
      pointerType: "mouse",
    });
    fireEvent.click(screen.getByRole("option", { name: "Recently added" }));
    fireEvent.click(screen.getByRole("radio", { name: "Video" }));
    fireEvent.change(
      screen.getByPlaceholderText("Filter by file name or path"),
      { target: { value: "nothing-here" } },
    );
    expect(screen.getByText("No groups match the filter.")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Group details" })).toBeNull();
    const clear = screen.getByRole("button", { name: "Clear all filters" });
    clear.focus();
    fireEvent.click(clear, { detail: 0 });

    const search = screen.getByPlaceholderText<HTMLInputElement>(
      "Filter by file name or path",
    );
    expect(search.value).toBe("");
    expect(document.activeElement).toBe(search);
    expect(
      screen.getByRole("radio", { name: "All" }).getAttribute("aria-checked"),
    ).toBe("true");
    const groups = within(
      screen.getByRole("complementary", { name: "Duplicate groups" }),
    )
      .getAllByRole("button")
      .filter((button) =>
        /beach\.jpg|trip\.mp4/.test(button.textContent ?? ""),
      );
    expect(groups.map((button) => button.textContent)).toEqual([
      expect.stringContaining("beach.jpg"),
      expect.stringContaining("trip.mp4"),
    ]);
  });

  it("reveals and copies a copy's path", async () => {
    renderWithProviders(<DuplicatesRoute />, { route: "/duplicates" });
    await screen.findByText("2 groups");
    fireEvent.click(
      detail().getAllByRole("button", { name: "Open containing folder" })[1],
    );
    fireEvent.click(
      detail().getAllByRole("button", { name: "Copy File Path" })[0],
    );
    await waitFor(() => {
      expect(mocks.openFolder).toHaveBeenCalledWith(
        2,
        sampleFileRow.workspaceId,
      );
      expect(mocks.copyFilePath).toHaveBeenCalledWith(
        1,
        sampleFileRow.workspaceId,
      );
    });
  });

  it("offers no folder or path for a paired PC's copies", async () => {
    const REMOTE_WS = "remote:0b6c8f9e-1d2a-4c3b-8e7f-9a0b1c2d3e4f:a1b2c3d4";
    mocks.duplicatesList.mockResolvedValue({
      ...result,
      groups: result.groups.map((g) => ({
        ...g,
        files: g.files.map((f) => ({ ...f, workspaceId: REMOTE_WS })),
      })),
    });
    renderWithProviders(<DuplicatesRoute />, { route: "/duplicates" });
    expect(await screen.findByText("2 groups")).toBeTruthy();
    expect(detail().getAllByRole("link", { name: /Open/ })).toHaveLength(2);
    expect(
      detail().queryByRole("button", { name: "Open containing folder" }),
    ).toBeNull();
    expect(
      detail().queryByRole("button", { name: "Copy File Path" }),
    ).toBeNull();
  });

  it("copies a group's hash and searches the list for its copies (#302)", async () => {
    const searched = vi.fn();
    window.addEventListener("meguri:show-matching-files", (e) =>
      searched((e as CustomEvent<string[]>).detail),
    );
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    renderWithProviders(<DuplicatesRoute />, { route: "/duplicates" });
    await screen.findByText("2 groups");
    fireEvent.click(detail().getByRole("button", { name: "Copy hash" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("aaaaaaaa1111"));

    fireEvent.click(detail().getByRole("button", { name: "Show in the list" }));
    expect(searched).toHaveBeenCalledWith(["hash:aaaaaaaa1111"]);
    expect(await screen.findByTestId("home")).toBeTruthy();
  });

  it("shows the empty state when there are no duplicates", async () => {
    mocks.duplicatesList.mockResolvedValue({
      groups: [],
      fileCount: 0,
      truncated: false,
    });
    renderWithProviders(<DuplicatesRoute />, { route: "/duplicates" });
    expect(await screen.findByText("No duplicate files found.")).toBeTruthy();
  });

  it("shows an error and retries when loading duplicates fails", async () => {
    mocks.duplicatesList
      .mockRejectedValueOnce(new Error("network failure"))
      .mockResolvedValueOnce({
        groups: [],
        fileCount: 0,
        truncated: false,
      });

    renderWithProviders(<DuplicatesRoute />, { route: "/duplicates" });

    const alert = await screen.findByRole("alert");

    expect(alert.textContent).toContain(
      "Could not load duplicate files. Please try again.",
    );

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    await waitFor(() => {
      expect(mocks.duplicatesList).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole("alert")).toBeNull();
    });

    expect(screen.getByText("No duplicate files found.")).toBeTruthy();
  });
});

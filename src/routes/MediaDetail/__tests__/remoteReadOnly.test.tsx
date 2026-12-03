// A paired PC's file in the detail view (#845): it is shown and played, but
// nothing that changes it, or hands it to this PC's shell, is drawn. Download
// is offered instead. A local file keeps every control.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { Route, Routes } from "react-router";
import "@/test/mockVirtualizer";
import MediaDetail from "@/routes/MediaDetail";
import type { FileDetail } from "@/ipc/types";
import {
  defaultAppStatus,
  defaultWorkspacesList,
  sampleFileDetail,
  WS_ID,
} from "@/test/fixtures";
import { renderWithProviders } from "@/test/renderWithProviders";
import { remoteWorkspaceId } from "@shared/workspaceIds";

const PEER = "0b6c8f9e-1d2a-4c3b-8e7f-9a0b1c2d3e4f";
const REMOTE_WS = remoteWorkspaceId(PEER, "a1b2c3d4");

type Impl = Record<string, (...a: unknown[]) => unknown>;

const mocks = vi.hoisted(() => {
  /** Every api method called, by name. */
  const calls: string[] = [];
  const impl: Impl = {};
  return { calls, impl, toastSuccess: vi.fn(), toastError: vi.fn() };
});

// Any method answers (undefined unless given an implementation), so a write
// the view should not make shows up in `calls` rather than as a crash.
vi.mock("@/ipc/client", () => ({
  api: new Proxy(
    {},
    {
      get:
        (_t, name: string) =>
        (...args: unknown[]) => {
          mocks.calls.push(name);
          const impl = mocks.impl[name];
          return Promise.resolve(impl ? impl(...args) : undefined);
        },
    },
  ),
  events: { onThumbDone: () => () => {} },
  ALL_ID: "__all__",
  COLLECTION_ID_PREFIX: "collection:",
  collectionTarget: (id: string) => `collection:${id}`,
}));
vi.mock("sonner", () => ({
  toast: { success: mocks.toastSuccess, error: mocks.toastError },
}));

const detail = (workspaceId: string): FileDetail => ({
  ...sampleFileDetail,
  workspaceId,
  tags: [
    { id: 10, name: "beach", namespace: "", source: "manual", score: null },
  ],
  bookmarks: [{ id: 5, sec: 30, createdAt: 0 }],
});

function setup(workspaceId: string) {
  const remote = workspaceId === REMOTE_WS;
  mocks.calls.length = 0;
  mocks.impl = {
    appStatus: () => ({
      ...defaultAppStatus,
      workspaceId,
      remote: remote
        ? {
            peerId: PEER,
            host: "study-pc",
            workspace: "Movies",
            status: "online",
          }
        : undefined,
    }),
    workspacesList: () => ({
      ...defaultWorkspacesList,
      collections: [
        {
          id: "watch-later",
          name: "Watch Later",
          active: false,
          items: [],
          createdAt: 0,
          updatedAt: 0,
          locked: true,
        },
      ],
    }),
    fileGet: () => detail(workspaceId),
    filesSearch: () => ({ items: [], nextCursor: null }),
    peerFileDownload: () => ({ saved: true }),
  };
  renderWithProviders(
    <Routes>
      <Route path="file/:id" element={<MediaDetail />} />
    </Routes>,
    { route: `/file/1?ws=${encodeURIComponent(workspaceId)}&autoplay=0` },
  );
}

/** The names a read-only file must not offer. */
const EDITING = [
  "Add to favorites",
  "Add to Watch Later",
  "Open externally",
  "More actions",
  "Add to collection",
  "Bookmark the current position",
  "Save the current frame as an image",
  "Set as main thumbnail",
  "Remove bookmark",
  "Remove tag",
];

describe("detail view of a paired PC's file", () => {
  beforeEach(() => {
    mocks.toastSuccess.mockReset();
    mocks.toastError.mockReset();
  });

  it("shows no editing control and offers Download", async () => {
    setup(REMOTE_WS);
    await screen.findByRole("button", { name: "Download" });

    for (const name of EDITING)
      expect(screen.queryByRole("button", { name })).toBeNull();
    expect(
      screen.queryByPlaceholderText("Add a tag and press Enter"),
    ).toBeNull();
    expect(screen.queryByText(/Add a note/)).toBeNull();
    // The rating is still drawn, as stars that cannot be pressed.
    for (const star of screen.getAllByRole("button", { name: /stars$/ }))
      expect(star.hasAttribute("disabled")).toBe(true);
  });

  it("downloads the file under its name, from its own workspace", async () => {
    setup(REMOTE_WS);
    const download = vi.fn(() => ({ saved: true }));
    mocks.impl.peerFileDownload = download;
    fireEvent.click(await screen.findByRole("button", { name: "Download" }));

    await waitFor(() =>
      expect(mocks.toastSuccess).toHaveBeenCalledWith("Saved"),
    );
    expect(download).toHaveBeenCalledWith({
      workspaceId: REMOTE_WS,
      fileId: 1,
      name: "sample.mp4",
    });
  });

  it("toasts the error when the download fails", async () => {
    setup(REMOTE_WS);
    mocks.impl.peerFileDownload = () => {
      throw new Error("host went away");
    };
    fireEvent.click(await screen.findByRole("button", { name: "Download" }));

    await waitFor(() =>
      expect(mocks.toastError).toHaveBeenCalledWith(
        "Couldn't download the file",
        { description: "host went away" },
      ),
    );
  });

  it("edit hotkeys are inert on a remote file", async () => {
    setup(REMOTE_WS);
    // The file and the Watch Later collection loaded: everything a key
    // could act through is in place.
    await screen.findByRole("heading", { name: "sample.mp4" });
    await waitFor(() => expect(mocks.calls).toContain("workspacesList"));
    await act(() => Promise.resolve());
    mocks.calls.length = 0;

    for (const code of ["KeyW", "Digit1", "Digit3", "Digit5", "KeyT"]) {
      act(() => {
        window.dispatchEvent(
          new KeyboardEvent("keydown", { code, key: code.slice(-1) }),
        );
      });
    }
    await act(() => Promise.resolve());
    expect(mocks.calls).toEqual([]);
  });

  it("a local file keeps every control and offers no Download", async () => {
    setup(WS_ID);
    await screen.findByRole("button", { name: "Open externally" });

    for (const name of EDITING)
      expect(screen.getByRole("button", { name })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Download" })).toBeNull();
  });
});

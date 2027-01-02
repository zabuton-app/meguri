// @vitest-environment jsdom
// happy-dom builds its own DataTransfer instead of using the plain object passed
// to fireEvent, so dropEffect writes are not seen.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import type { QueryClient } from "@tanstack/react-query";
import { WorkspaceRail } from "@/components/WorkspaceRail";
import { HomeHeader } from "@/routes/Home/HomeHeader";
import { useActiveRemote } from "@/hooks/useActiveRemote";
import { defaultAppStatus, defaultWorkspacesList } from "@/test/fixtures";
import {
  createTestQueryClient,
  renderWithProviders,
} from "@/test/renderWithProviders";
import { FILE_DRAG_MIME } from "@/lib/fileDrag";
import { onOpenHelp, onOpenShortcuts } from "@/lib/ui-events";
import type { PeersState, PeerView } from "@shared/ipc/schema";

const mocks = vi.hoisted(() => ({
  appStatus: vi.fn(),
  workspacesList: vi.fn(),
  workspaceSwitch: vi.fn(),
  workspaceAdd: vi.fn(),
  workspaceRemove: vi.fn(),
  workspaceAddDropped: vi.fn(),
  collectionSetMembership: vi.fn(),
  peersGet: vi.fn(),
  peersChanged: new Set<() => void>(),
}));

const toasts = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}));

vi.mock("@/hooks/useLogo", () => ({
  useLogo: () => ({ logo: "default" }),
  useLogoImages: () => ({ default: "logo.png" }),
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), toasts),
  Toaster: () => null,
}));

vi.mock("@/ipc/client", () => ({
  api: {
    appStatus: () => mocks.appStatus(),
    workspacesList: () => mocks.workspacesList(),
    workspaceSwitch: (id: string) => mocks.workspaceSwitch(id),
    workspaceAdd: () => mocks.workspaceAdd(),
    workspaceRemove: (input: { id: string }) => mocks.workspaceRemove(input.id),
    workspaceReorder: vi.fn().mockResolvedValue(undefined),
    collectionCreate: vi.fn().mockResolvedValue({ id: "c1" }),
    collectionRemove: vi.fn().mockResolvedValue(undefined),
    collectionReorder: vi.fn().mockResolvedValue(undefined),
    workspaceAddDropped: (file: File) => mocks.workspaceAddDropped(file),
    collectionSetMembership: (...args: unknown[]) =>
      mocks.collectionSetMembership(...args),
    peersGet: () => mocks.peersGet(),
  },
  events: {
    onWorkspaceChanged: vi.fn().mockReturnValue(() => {}),
    onScanDone: vi.fn().mockReturnValue(() => {}),
    onPeersChanged: (cb: () => void) => {
      mocks.peersChanged.add(cb);
      return () => mocks.peersChanged.delete(cb);
    },
  },
  ALL_ID: "__all__",
  COLLECTION_ID_PREFIX: "collection:",
  collectionTarget: (id: string) => `collection:${id}`,
}));

const PEERS_OFF: PeersState = {
  enabled: false,
  encrypted: true,
  thisName: "desk-pc",
  peers: [],
};
const STUDY: PeerView = {
  id: "study-pc",
  name: "study-pc",
  status: "online",
  lastConnectedAt: null,
  collapsed: false,
  allId: null,
  collections: [],
  workspaces: [{ id: "remote:study:movies", name: "Movies" }],
};

/** Until the peers answer has been taken in, so an absence means something. */
async function peersSettled(qc: QueryClient): Promise<void> {
  await waitFor(() => {
    const state = qc.getQueryState(["peers"]);
    expect(state?.status).toBe("success");
    expect(state?.fetchStatus).toBe("idle");
  });
  await act(async () => {});
}

/** Home's header as Home feeds it: the remote from app_status. */
function Header() {
  const remote = useActiveRemote();
  return (
    <HomeHeader
      root="/media"
      rootFetched
      collection={null}
      onEditCollection={() => {}}
      workspace={null}
      onEditWorkspace={() => {}}
      view="grid"
      onSetView={() => {}}
      folderView={false}
      onToggleByFolder={() => {}}
      folderAvailable={false}
      scanning={false}
      ready
      onScan={() => {}}
      onScanWithDeleted={() => {}}
      onRebuild={() => {}}
      remote={remote}
      t={(k) => k}
    />
  );
}

describe("WorkspaceRail", () => {
  beforeEach(() => {
    mocks.appStatus.mockResolvedValue(defaultAppStatus);
    mocks.workspacesList.mockResolvedValue(defaultWorkspacesList);
    mocks.workspaceSwitch.mockResolvedValue(undefined);
    mocks.workspaceAdd.mockResolvedValue({ added: false });
    mocks.workspaceRemove.mockResolvedValue(undefined);
    mocks.workspaceSwitch.mockClear();
    mocks.peersGet.mockResolvedValue(PEERS_OFF);
  });

  it("renders workspace entries from IPC", async () => {
    renderWithProviders(<WorkspaceRail />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Media" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Other" })).toBeTruthy();
    });
  });

  it("lists Home first, which opens it and cannot be removed", async () => {
    mocks.workspacesList.mockResolvedValue({
      ...defaultWorkspacesList,
      workspaces: [
        { id: "__home__", path: "", label: "Home", active: false },
        ...defaultWorkspacesList.workspaces,
      ],
    });
    renderWithProviders(<WorkspaceRail />);
    const home = await screen.findByRole("button", { name: "Home" });
    const all = screen.getByRole("button", { name: "All" });
    expect(
      home.compareDocumentPosition(all) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getAllByTitle("Delete workspace")).toHaveLength(2);
    fireEvent.click(home);
    await waitFor(() =>
      expect(mocks.workspaceSwitch).toHaveBeenCalledWith("__home__"),
    );
  });

  // A hook user stylesheets (custom.css) target; renaming it breaks theirs.
  it("marks the rail with data-slot for custom CSS", () => {
    const { container } = renderWithProviders(<WorkspaceRail />);
    expect(
      container.querySelector('nav[data-slot="workspace-rail"]'),
    ).toBeTruthy();
  });

  // The logo heads the rail's column: in the title bar above, unless the
  // window buttons take the bar's left end (#578).
  it("shows the logo only while the window buttons are on the left", () => {
    localStorage.setItem(
      "meguri.prefs",
      JSON.stringify({ windowButtons: "left" }),
    );
    const { container, unmount } = renderWithProviders(<WorkspaceRail />);
    expect(container.querySelector('img[src="logo.png"]')).toBeTruthy();
    unmount();
    localStorage.setItem(
      "meguri.prefs",
      JSON.stringify({ windowButtons: "right" }),
    );
    const right = renderWithProviders(<WorkspaceRail />);
    expect(right.container.querySelector('img[src="logo.png"]')).toBeNull();
    localStorage.removeItem("meguri.prefs");
  });

  it("opens the help and the keyboard shortcuts from their own buttons", () => {
    const help = vi.fn();
    const shortcuts = vi.fn();
    const offHelp = onOpenHelp(help);
    const offShortcuts = onOpenShortcuts(shortcuts);
    try {
      renderWithProviders(<WorkspaceRail />);
      fireEvent.click(screen.getByRole("button", { name: "Help" }));
      expect(help).toHaveBeenCalledOnce();
      expect(shortcuts).not.toHaveBeenCalled();
      fireEvent.click(
        screen.getByRole("button", { name: "Keyboard shortcuts" }),
      );
      expect(shortcuts).toHaveBeenCalledOnce();
      expect(help).toHaveBeenCalledOnce();
    } finally {
      offHelp();
      offShortcuts();
    }
  });

  describe("paired PCs", () => {
    it("switch off hides the groups", async () => {
      mocks.peersGet.mockResolvedValue({ ...PEERS_OFF, peers: [STUDY] });
      const queryClient = createTestQueryClient();
      renderWithProviders(<WorkspaceRail />, { queryClient });
      await screen.findByRole("button", { name: "Other" });
      await peersSettled(queryClient);
      expect(screen.queryByRole("button", { name: "study-pc" })).toBeNull();
    });

    it("turning the switch off while a remote workspace is open brings the local view back", async () => {
      mocks.peersGet.mockResolvedValue({
        ...PEERS_OFF,
        enabled: true,
        peers: [STUDY],
      });
      mocks.appStatus.mockResolvedValue({
        ...defaultAppStatus,
        workspaceId: "remote:study:movies",
        remote: {
          peerId: "study-pc",
          host: "study-pc",
          workspace: "Movies",
          status: "online",
        },
      });
      const queryClient = createTestQueryClient();
      renderWithProviders(
        <>
          <WorkspaceRail />
          <Header />
        </>,
        { queryClient },
      );
      await screen.findByRole("button", { name: "study-pc" });
      await screen.findByText("Read-only");
      expect(screen.queryByText("/media")).toBeNull();

      // Main turns peers off, leaves the remote workspace and says so.
      mocks.peersGet.mockResolvedValue(PEERS_OFF);
      mocks.appStatus.mockResolvedValue(defaultAppStatus);
      act(() => mocks.peersChanged.forEach((cb) => cb()));

      await screen.findByText("/media");
      expect(screen.queryByText("Read-only")).toBeNull();
      await peersSettled(queryClient);
      expect(screen.queryByRole("button", { name: "study-pc" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Movies" })).toBeNull();
    });

    it("shows the groups after the add-workspace tile", async () => {
      mocks.peersGet.mockResolvedValue({
        ...PEERS_OFF,
        enabled: true,
        peers: [STUDY],
      });
      renderWithProviders(<WorkspaceRail />);
      const pill = await screen.findByRole("button", { name: "study-pc" });
      const add = screen.getByTitle("Add video directory");
      expect(
        add.compareDocumentPosition(pill) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it("clicking a tile calls workspaceSwitch with the remote ID and marks it selected", async () => {
      mocks.peersGet.mockResolvedValue({
        ...PEERS_OFF,
        enabled: true,
        peers: [STUDY],
      });
      renderWithProviders(<WorkspaceRail />);
      const movies = await screen.findByRole("button", { name: "Movies" });
      expect(movies.getAttribute("aria-current")).toBeNull();

      // Main makes the remote workspace the active one.
      mocks.workspaceSwitch.mockImplementation(async () => {
        mocks.appStatus.mockResolvedValue({
          ...defaultAppStatus,
          workspaceId: "remote:study:movies",
          remote: {
            peerId: "study-pc",
            host: "study-pc",
            workspace: "Movies",
            status: "online",
          },
        });
      });
      fireEvent.click(movies);
      await waitFor(() =>
        expect(mocks.workspaceSwitch).toHaveBeenCalledWith(
          "remote:study:movies",
        ),
      );
      await waitFor(() =>
        expect(
          screen
            .getByRole("button", { name: "Movies" })
            .getAttribute("aria-current"),
        ).toBe("true"),
      );
    });
  });

  it("switches workspace when an inactive entry is clicked", async () => {
    renderWithProviders(<WorkspaceRail />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Other" })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Other" }));

    await waitFor(() =>
      expect(mocks.workspaceSwitch).toHaveBeenCalledWith("ws-other"),
    );
  });

  it("does not switch when clicking the already-active workspace", async () => {
    renderWithProviders(<WorkspaceRail />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Media" })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Media" }));
    expect(mocks.workspaceSwitch).not.toHaveBeenCalled();
  });

  describe("Watch Later", () => {
    const watchLater = {
      id: "watch-later",
      name: "Watch Later",
      emoji: "🕒",
      active: false,
      items: [],
      createdAt: 0,
      updatedAt: 0,
      locked: true,
    };
    const userCollection = {
      id: "c1",
      name: "Favourites",
      active: false,
      items: [],
      createdAt: 0,
      updatedAt: 0,
      locked: false,
    };

    beforeEach(() => {
      mocks.workspacesList.mockResolvedValue({
        ...defaultWorkspacesList,
        collections: [watchLater, userCollection],
      });
    });

    it("renders the locked collection with its translated name", async () => {
      renderWithProviders(<WorkspaceRail />);

      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: "Watch Later" }),
        ).toBeTruthy();
      });
    });

    it("keeps the clock's hands while it is selected", async () => {
      mocks.workspacesList.mockResolvedValue({
        ...defaultWorkspacesList,
        collections: [{ ...watchLater, emoji: undefined, active: true }],
      });
      renderWithProviders(<WorkspaceRail />);
      const tile = await screen.findByRole("button", { name: "Watch Later" });
      expect(
        tile.querySelector(".lucide-clock")!.getAttribute("class"),
      ).not.toContain("fill-current");
    });

    it("switches to the collection when clicked", async () => {
      renderWithProviders(<WorkspaceRail />);

      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: "Watch Later" }),
        ).toBeTruthy();
      });

      fireEvent.click(screen.getByRole("button", { name: "Watch Later" }));

      await waitFor(() =>
        expect(mocks.workspaceSwitch).toHaveBeenCalledWith(
          "collection:watch-later",
        ),
      );
    });

    it("renders directly after the All entry and before user collections", async () => {
      const { container } = renderWithProviders(<WorkspaceRail />);

      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: "Watch Later" }),
        ).toBeTruthy();
      });

      const labels = Array.from(
        container.querySelectorAll("button[aria-label]"),
      ).map((el) => el.getAttribute("aria-label"));
      expect(labels.indexOf("Watch Later")).toBe(labels.indexOf("All") + 1);
      expect(labels.indexOf("Watch Later")).toBeLessThan(
        labels.indexOf("Favourites"),
      );
    });

    it("carries no remove affordance, unlike user collections", async () => {
      renderWithProviders(<WorkspaceRail />);

      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: "Watch Later" }),
        ).toBeTruthy();
      });

      // User collections render a hover × button titled "Delete collection";
      // the locked one must not, so there is exactly one such button.
      expect(screen.getAllByTitle("Delete collection")).toHaveLength(1);
    });

    it("is not registered as a draggable sortable item", async () => {
      renderWithProviders(<WorkspaceRail />);

      const button = await screen.findByRole("button", {
        name: "Watch Later",
      });
      // dnd-kit's useSortable applies these to every draggable element.
      expect(button.getAttribute("aria-roledescription")).toBeNull();
      expect(button.getAttribute("aria-describedby")).toBeNull();
    });
  });

  describe("drag and drop", () => {
    const watchLater = {
      id: "watch-later",
      name: "Watch Later",
      emoji: "🕒",
      active: false,
      items: [],
      createdAt: 0,
      updatedAt: 0,
      locked: true,
    };
    const userCollection = {
      id: "c1",
      name: "Favourites",
      active: false,
      items: [],
      createdAt: 0,
      updatedAt: 0,
      locked: false,
    };
    const files = [
      { workspaceId: "ws-a", fileId: 1 },
      { workspaceId: "ws-b", fileId: 2 },
    ];
    const fileDrag = () => ({
      types: [FILE_DRAG_MIME],
      getData: (type: string) =>
        type === FILE_DRAG_MIME ? JSON.stringify(files) : "",
      dropEffect: "none",
    });

    beforeEach(() => {
      mocks.workspacesList.mockResolvedValue({
        ...defaultWorkspacesList,
        collections: [watchLater, userCollection],
      });
      mocks.collectionSetMembership.mockReset();
      mocks.collectionSetMembership.mockResolvedValue({ changed: 2 });
      mocks.workspaceAddDropped.mockReset();
      mocks.workspaceAddDropped.mockResolvedValue({
        added: true,
        id: "ws-new",
        scanJobId: "job-1",
      });
    });

    it("adds dropped files to a user collection", async () => {
      renderWithProviders(<WorkspaceRail />);
      const target = await screen.findByRole("button", { name: "Favourites" });

      fireEvent.dragEnter(target, { dataTransfer: fileDrag() });
      fireEvent.dragOver(target, { dataTransfer: fileDrag() });
      fireEvent.drop(target, { dataTransfer: fileDrag() });

      await waitFor(() =>
        expect(mocks.collectionSetMembership).toHaveBeenCalledWith(
          "c1",
          [
            { workspaceId: "ws-a", fileIds: [1] },
            { workspaceId: "ws-b", fileIds: [2] },
          ],
          "add",
        ),
      );
    });

    it("words a single added file in the singular", async () => {
      mocks.collectionSetMembership.mockResolvedValue({ changed: 1 });
      renderWithProviders(<WorkspaceRail />);
      const target = await screen.findByRole("button", { name: "Favourites" });

      fireEvent.drop(target, { dataTransfer: fileDrag() });

      await waitFor(() =>
        expect(toasts.success).toHaveBeenCalledWith(
          'Added 1 file to "Favourites"',
        ),
      );
    });

    it("words a single file already in the collection in the singular", async () => {
      mocks.collectionSetMembership.mockResolvedValue({ changed: 0 });
      renderWithProviders(<WorkspaceRail />);
      const target = await screen.findByRole("button", { name: "Favourites" });
      const single = {
        ...fileDrag(),
        getData: () => JSON.stringify([{ workspaceId: "ws-a", fileId: 1 }]),
      };

      fireEvent.drop(target, { dataTransfer: single });

      await waitFor(() =>
        expect(toasts.info).toHaveBeenCalledWith('Already in "Favourites"'),
      );
    });

    it("adds dropped files to Watch Later", async () => {
      renderWithProviders(<WorkspaceRail />);
      const target = await screen.findByRole("button", {
        name: "Watch Later",
      });

      fireEvent.drop(target, { dataTransfer: fileDrag() });

      await waitFor(() =>
        expect(mocks.collectionSetMembership).toHaveBeenCalledWith(
          "watch-later",
          expect.any(Array),
          "add",
        ),
      );
    });

    it("does not accept files on workspaces or All", async () => {
      renderWithProviders(<WorkspaceRail />);
      const workspace = await screen.findByRole("button", { name: "Media" });
      const all = screen.getByRole("button", { name: "All" });

      for (const target of [workspace, all]) {
        const dataTransfer = { ...fileDrag(), dropEffect: "unset" };
        fireEvent.dragOver(target, { dataTransfer });
        // Shown to the user as a refused drop.
        expect(dataTransfer.dropEffect).toBe("none");
        fireEvent.drop(target, { dataTransfer: fileDrag() });
      }
      expect(mocks.collectionSetMembership).not.toHaveBeenCalled();
    });

    it("confirms and registers a folder dropped from the OS", async () => {
      renderWithProviders(<WorkspaceRail />);
      await screen.findByRole("button", { name: "Media" });
      const dir = new File([], "Movies");
      const osDrag = () => ({
        types: ["Files"],
        items: [
          {
            kind: "file",
            getAsFile: () => dir,
            webkitGetAsEntry: () => ({ isDirectory: true }),
          },
        ],
        dropEffect: "none",
      });

      fireEvent.dragEnter(window, { dataTransfer: osDrag() });
      expect(await screen.findByTestId("folder-drop-overlay")).toBeTruthy();

      fireEvent.drop(window, { dataTransfer: osDrag() });
      await waitFor(() =>
        expect(screen.queryByTestId("folder-drop-overlay")).toBeNull(),
      );

      expect(
        await screen.findByText('Add "Movies" as a workspace and scan it?'),
      ).toBeTruthy();
      expect(mocks.workspaceAddDropped).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Add" }));

      await waitFor(() =>
        expect(mocks.workspaceAddDropped).toHaveBeenCalledWith(dir),
      );
    });

    it("does not register dropped files that are not folders", async () => {
      renderWithProviders(<WorkspaceRail />);
      await screen.findByRole("button", { name: "Media" });

      fireEvent.drop(window, {
        dataTransfer: {
          types: ["Files"],
          items: [
            {
              kind: "file",
              getAsFile: () => new File([], "clip.mp4"),
              webkitGetAsEntry: () => ({ isDirectory: false }),
            },
          ],
        },
      });

      await new Promise((r) => setTimeout(r, 0));
      expect(screen.queryByText(/as a workspace and scan it\?/)).toBeNull();
      expect(mocks.workspaceAddDropped).not.toHaveBeenCalled();
      expect(toasts.info).toHaveBeenCalledWith(
        "Meguri indexes folders, not individual files. Drop a folder instead.",
      );
    });

    const osDrop = (...dirs: File[]) => ({
      dataTransfer: {
        types: ["Files"],
        items: dirs.map((dir) => ({
          kind: "file",
          getAsFile: () => dir,
          webkitGetAsEntry: () => ({ isDirectory: true }),
        })),
      },
    });

    it("queues a folder dropped while a confirm is still open", async () => {
      renderWithProviders(<WorkspaceRail />);
      await screen.findByRole("button", { name: "Media" });
      const first = new File([], "First");
      const second = new File([], "Second");

      fireEvent.drop(window, osDrop(first));
      await screen.findByText('Add "First" as a workspace and scan it?');
      // A second drop must not replace the open prompt and strand the first.
      fireEvent.drop(window, osDrop(second));
      fireEvent.click(screen.getByRole("button", { name: "Add" }));
      await waitFor(() =>
        expect(mocks.workspaceAddDropped).toHaveBeenCalledWith(first),
      );

      await screen.findByText('Add "Second" as a workspace and scan it?');
      fireEvent.click(screen.getByRole("button", { name: "Add" }));
      await waitFor(() =>
        expect(mocks.workspaceAddDropped).toHaveBeenCalledWith(second),
      );
      expect(mocks.workspaceAddDropped).toHaveBeenCalledTimes(2);
    });

    it("reports a dropped path main refused as not a folder", async () => {
      mocks.workspaceAddDropped.mockResolvedValue({
        added: false,
        notDirectory: true,
      });
      renderWithProviders(<WorkspaceRail />);
      await screen.findByRole("button", { name: "Media" });

      fireEvent.drop(window, osDrop(new File([], "Gone")));
      await screen.findByText('Add "Gone" as a workspace and scan it?');
      fireEvent.click(screen.getByRole("button", { name: "Add" }));

      await waitFor(() =>
        expect(toasts.error).toHaveBeenCalledWith(
          '"Gone" is not a folder, so it was not added',
        ),
      );
    });

    it("ignores an OS drag while an in-app drag is in progress", async () => {
      renderWithProviders(<WorkspaceRail />);
      await screen.findByRole("button", { name: "Media" });

      fireEvent.dragStart(document.body);
      fireEvent.dragEnter(window, { dataTransfer: { types: ["Files"] } });
      expect(screen.queryByTestId("folder-drop-overlay")).toBeNull();
    });

    it("clears a stuck drop zone on the next pointer move", async () => {
      renderWithProviders(<WorkspaceRail />);
      await screen.findByRole("button", { name: "Media" });

      // An OS drag cancelled outside the window can end without a dragleave.
      fireEvent.dragEnter(window, { dataTransfer: { types: ["Files"] } });
      expect(await screen.findByTestId("folder-drop-overlay")).toBeTruthy();
      fireEvent.mouseMove(window);
      await waitFor(() =>
        expect(screen.queryByTestId("folder-drop-overlay")).toBeNull(),
      );
    });

    it("leaves text dropped into an input to the browser", async () => {
      const { container } = renderWithProviders(
        <>
          <WorkspaceRail />
          <input aria-label="field" />
        </>,
      );
      await screen.findByRole("button", { name: "Media" });
      const input = container.querySelector("input")!;

      const handled = fireEvent.drop(input, {
        dataTransfer: { types: ["text/plain"], items: [] },
      });
      // Not cancelled: the browser inserts the text.
      expect(handled).toBe(true);
    });

    it("cancels a drop it does not handle, so the window never navigates", async () => {
      renderWithProviders(<WorkspaceRail />);
      await screen.findByRole("button", { name: "Media" });

      const handled = fireEvent.drop(window, {
        dataTransfer: { types: ["text/uri-list"], items: [] },
      });
      expect(handled).toBe(false);
    });
  });
});

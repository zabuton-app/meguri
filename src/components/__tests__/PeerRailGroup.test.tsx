import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type {
  AppStatus,
  PeerStatus,
  PeersState,
  PeerView,
} from "@shared/ipc/schema";
import { PeerRailGroups } from "@/components/PeerRailGroup";
import { defaultAppStatus } from "@/test/fixtures";
import {
  createTestQueryClient,
  renderWithProviders,
} from "@/test/renderWithProviders";

const mocks = vi.hoisted(() => ({
  appStatus: vi.fn<() => Promise<AppStatus>>(),
  peersGet: vi.fn<() => Promise<PeersState>>(),
  peerSetCollapsed:
    vi.fn<(id: string, collapsed: boolean) => Promise<PeersState>>(),
  peerCheck: vi.fn<(id: string) => Promise<PeersState>>(),
  peerRemove: vi.fn<(id: string) => Promise<PeersState>>(),
}));

vi.mock("@/ipc/client", () => ({
  api: {
    appStatus: () => mocks.appStatus(),
    peersGet: () => mocks.peersGet(),
    peerSetCollapsed: (id: string, collapsed: boolean) =>
      mocks.peerSetCollapsed(id, collapsed),
    peerCheck: (id: string) => mocks.peerCheck(id),
    peerRemove: (id: string) => mocks.peerRemove(id),
  },
  events: { onPeersChanged: () => () => {} },
}));

function peer(id: string, status: PeerStatus, extra?: Partial<PeerView>) {
  return {
    id,
    name: id,
    status,
    lastConnectedAt: null,
    collapsed: false,
    allId: null,
    collections: [],
    workspaces: [],
    ...extra,
  } satisfies PeerView;
}

const STUDY = peer("study-pc", "online", {
  allId: "remote:study:__all__",
  workspaces: [
    { id: "remote:study:movies", name: "Movies", emoji: "🎬" },
    { id: "remote:study:music", name: "Music" },
  ],
});
const LAPTOP = peer("laptop", "offline", {
  collapsed: true,
  workspaces: [{ id: "remote:laptop:photos", name: "Photos" }],
});

function state(peers: PeerView[], enabled = true): PeersState {
  return { enabled, encrypted: true, thisName: "desk-pc", peers };
}

const pill = (name: string) => screen.findByRole("button", { name });

beforeEach(() => {
  for (const fn of Object.values(mocks)) fn.mockReset();
  mocks.appStatus.mockResolvedValue(defaultAppStatus);
});

describe("PeerRailGroups", () => {
  it("switch off hides the groups", async () => {
    mocks.peersGet.mockResolvedValue(state([STUDY], false));
    const queryClient = createTestQueryClient();
    const { container } = renderWithProviders(
      <PeerRailGroups onOpen={vi.fn()} />,
      { queryClient },
    );
    // Absence counts only once the answer has been taken in.
    await waitFor(() =>
      expect(queryClient.getQueryState(["peers"])?.status).toBe("success"),
    );
    await act(async () => {});
    expect(container.querySelector("[data-peer-group]")).toBeNull();
  });

  it("renders a group per peer in pairing order", async () => {
    mocks.peersGet.mockResolvedValue(state([STUDY, LAPTOP]));
    const { container } = renderWithProviders(
      <PeerRailGroups onOpen={vi.fn()} />,
    );
    await pill("study-pc");
    const groups = [...container.querySelectorAll("[data-peer-group]")];
    expect(groups.map((g) => g.getAttribute("data-peer-group"))).toEqual([
      "study-pc",
      "laptop",
    ]);
  });

  it("collapsed shows only the pill", async () => {
    mocks.peersGet.mockResolvedValue(state([LAPTOP]));
    const { container } = renderWithProviders(
      <PeerRailGroups onOpen={vi.fn()} />,
    );
    const button = await pill("laptop");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    const group = container.querySelector('[data-peer-group="laptop"]')!;
    expect(within(group as HTMLElement).getAllByRole("button")).toEqual([
      button,
    ]);
  });

  it("expanded shows the All tile and a tile per shared workspace", async () => {
    mocks.peersGet.mockResolvedValue(state([STUDY]));
    renderWithProviders(<PeerRailGroups onOpen={vi.fn()} />);
    expect((await pill("study-pc")).getAttribute("aria-expanded")).toBe("true");
    expect(
      screen.getByRole("button", { name: "All on study-pc" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Movies" }).textContent).toBe(
      "🎬",
    );
    expect(screen.getByRole("button", { name: "Music" }).textContent).toBe(
      "MU",
    );
  });

  it("no All tile for a single shared workspace", async () => {
    mocks.peersGet.mockResolvedValue(
      state([
        peer("solo", "online", {
          workspaces: [{ id: "remote:solo:a", name: "Anime" }],
        }),
      ]),
    );
    renderWithProviders(<PeerRailGroups onOpen={vi.fn()} />);
    await screen.findByRole("button", { name: "Anime" });
    expect(screen.queryByRole("button", { name: /^All on/ })).toBeNull();
  });

  it("toggling calls peerSetCollapsed", async () => {
    mocks.peersGet.mockResolvedValue(state([STUDY]));
    mocks.peerSetCollapsed.mockResolvedValue(
      state([{ ...STUDY, collapsed: true }]),
    );
    renderWithProviders(<PeerRailGroups onOpen={vi.fn()} />);
    fireEvent.click(await pill("study-pc"));
    await waitFor(() =>
      expect(mocks.peerSetCollapsed).toHaveBeenCalledWith("study-pc", true),
    );
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Movies" })).toBeNull(),
    );
    // Collapsing an online PC has nothing to check.
    expect(mocks.peerCheck).not.toHaveBeenCalled();
  });

  it("expanding an offline host calls peerCheck", async () => {
    mocks.peersGet.mockResolvedValue(state([LAPTOP]));
    mocks.peerSetCollapsed.mockResolvedValue(
      state([{ ...LAPTOP, collapsed: false }]),
    );
    mocks.peerCheck.mockResolvedValue(
      state([{ ...LAPTOP, collapsed: false, status: "online" }]),
    );
    renderWithProviders(<PeerRailGroups onOpen={vi.fn()} />);
    fireEvent.click(await pill("laptop"));
    await waitFor(() =>
      expect(mocks.peerSetCollapsed).toHaveBeenCalledWith("laptop", false),
    );
    expect(mocks.peerCheck).toHaveBeenCalledWith("laptop");
  });

  it("an offline host's pill and tiles are dimmed but still open", async () => {
    const onOpen = vi.fn();
    mocks.peersGet.mockResolvedValue(state([{ ...LAPTOP, collapsed: false }]));
    renderWithProviders(<PeerRailGroups onOpen={onOpen} />);
    const tile = await screen.findByRole("button", { name: "Photos" });
    expect((await pill("laptop")).className).toContain("opacity-60");
    expect(tile.className).toContain("opacity-60");
    fireEvent.click(tile);
    expect(onOpen).toHaveBeenCalledWith("remote:laptop:photos");
  });

  it("opens a tile by its remote ID and marks the active one", async () => {
    const onOpen = vi.fn();
    mocks.peersGet.mockResolvedValue(state([STUDY]));
    mocks.appStatus.mockResolvedValue({
      ...defaultAppStatus,
      workspaceId: "remote:study:movies",
      remote: {
        peerId: "study-pc",
        host: "study-pc",
        workspace: "Movies",
        status: "online",
        shared: true,
      },
    });
    renderWithProviders(<PeerRailGroups onOpen={onOpen} />);
    const movies = await screen.findByRole("button", { name: "Movies" });
    await waitFor(() =>
      expect(movies.getAttribute("aria-current")).toBe("true"),
    );
    expect(
      screen
        .getByRole("button", { name: "Music" })
        .getAttribute("aria-current"),
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Music" }));
    expect(onOpen).toHaveBeenCalledWith("remote:study:music");
    // The open one is not opened again.
    fireEvent.click(movies);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  describe("the host's collections", () => {
    const PEER_ID = "123e4567-e89b-12d3-a456-426614174000";
    const TRIPS = `remote:${PEER_ID}:collection:${PEER_ID}`;
    const LATER = `remote:${PEER_ID}:collection:watch-later`;
    const withCollections = (status: PeerStatus) =>
      peer("study-pc", status, {
        allId: "remote:study:__all__",
        workspaces: [{ id: "remote:study:movies", name: "Movies" }],
        // Listed out of order on purpose: Watch Later still comes first.
        collections: [
          { id: TRIPS, name: "Trips", emoji: "🧳", locked: false, count: 2 },
          { id: LATER, name: "Watch Later", locked: true, count: 0 },
        ],
      });
    const group = (container: HTMLElement) =>
      container.querySelector('[data-peer-group="study-pc"]') as HTMLElement;

    it("come after All and before the workspaces, Watch Later first and translated", async () => {
      mocks.peersGet.mockResolvedValue(state([withCollections("online")]));
      const { container } = renderWithProviders(
        <PeerRailGroups onOpen={vi.fn()} />,
      );
      await screen.findByRole("button", { name: "Trips" });
      const names = within(group(container))
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label"));
      expect(names).toEqual([
        "study-pc",
        "All on study-pc",
        "Watch Later",
        "Trips",
        "Movies",
      ]);
      // The rail's divider between the collections and the workspaces.
      const divider = group(container).querySelector("[data-rail-divider]");
      expect(divider).toBeTruthy();
      const trips = screen.getByRole("button", { name: "Trips" });
      const movies = screen.getByRole("button", { name: "Movies" });
      expect(
        trips.compareDocumentPosition(divider!) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        divider!.compareDocumentPosition(movies) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(screen.getByRole("button", { name: "Trips" }).textContent).toBe(
        "🧳",
      );
      expect(
        screen
          .getByRole("button", { name: "Watch Later" })
          .querySelector("svg.lucide-clock"),
      ).toBeTruthy();
    });

    it("no divider when the PC has only collections", async () => {
      mocks.peersGet.mockResolvedValue(
        state([
          peer("study-pc", "online", {
            allId: null,
            workspaces: [],
            collections: [
              { id: LATER, name: "Watch Later", locked: true, count: 0 },
            ],
          }),
        ]),
      );
      const { container } = renderWithProviders(
        <PeerRailGroups onOpen={vi.fn()} />,
      );
      await screen.findByRole("button", { name: "Watch Later" });
      expect(group(container).querySelector("[data-rail-divider]")).toBeNull();
    });

    it("open by their remote ID", async () => {
      const onOpen = vi.fn();
      mocks.peersGet.mockResolvedValue(state([withCollections("online")]));
      renderWithProviders(<PeerRailGroups onOpen={onOpen} />);
      fireEvent.click(
        await screen.findByRole("button", { name: "Watch Later" }),
      );
      expect(onOpen).toHaveBeenCalledWith(LATER);
    });

    it("offer nothing to edit", async () => {
      mocks.peersGet.mockResolvedValue(state([withCollections("online")]));
      renderWithProviders(<PeerRailGroups onOpen={vi.fn()} />);
      for (const name of ["Trips", "Watch Later"]) {
        fireEvent.contextMenu(await screen.findByRole("button", { name }));
        expect(screen.queryByRole("menu")).toBeNull();
      }
    });

    it("are dimmed with the group when the host is offline", async () => {
      mocks.peersGet.mockResolvedValue(state([withCollections("offline")]));
      renderWithProviders(<PeerRailGroups onOpen={vi.fn()} />);
      for (const name of ["Trips", "Watch Later"]) {
        expect(
          (await screen.findByRole("button", { name })).className,
        ).toContain("opacity-60");
      }
    });
  });

  it("initials for unusual names", async () => {
    mocks.peersGet.mockResolvedValue(
      state([
        peer("a-very-long-machine-name-for-the-living-room", "online"),
        peer("🎮 gaming", "online"),
        peer("書斎のPC", "online"),
      ]),
    );
    renderWithProviders(<PeerRailGroups onOpen={vi.fn()} />);
    const text = async (name: string) => (await pill(name)).textContent;
    expect(await text("a-very-long-machine-name-for-the-living-room")).toBe(
      "AV",
    );
    expect(await text("🎮 gaming")).toBe("🎮G");
    expect(await text("書斎のPC")).toBe("書斎");
  });

  it("the pill's title carries name, status and count", async () => {
    mocks.peersGet.mockResolvedValue(state([STUDY, LAPTOP]));
    renderWithProviders(<PeerRailGroups onOpen={vi.fn()} />);
    expect((await pill("study-pc")).title).toBe(
      "study-pc\nOnline · sharing 2 workspaces",
    );
    expect((await pill("laptop")).title).toBe(
      "laptop\nOffline · sharing 1 workspace",
    );
  });

  it("an offline host's dot is a ring, an online one's a fill", async () => {
    mocks.peersGet.mockResolvedValue(state([STUDY, LAPTOP]));
    renderWithProviders(<PeerRailGroups onOpen={vi.fn()} />);
    const dot = async (name: string) =>
      (await pill(name)).querySelector("[data-tone]")!.className;
    expect(await dot("study-pc")).toContain("bg-success");
    expect(await dot("laptop")).toContain("border-warn");
    expect(await dot("laptop")).not.toContain("bg-warn");
  });

  it('"Remove this PC" confirms then calls peerRemove', async () => {
    mocks.peersGet.mockResolvedValue(state([STUDY]));
    mocks.peerRemove.mockResolvedValue(state([]));
    renderWithProviders(<PeerRailGroups onOpen={vi.fn()} />);
    fireEvent.contextMenu(await pill("study-pc"));
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Remove this PC" }),
    );
    const dialog = await screen.findByRole("alertdialog");
    expect(mocks.peerRemove).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(mocks.peerRemove).toHaveBeenCalledWith("study-pc"),
    );
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "study-pc" })).toBeNull(),
    );
  });
});

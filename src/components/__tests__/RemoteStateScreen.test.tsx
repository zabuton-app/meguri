// What a remote workspace shows when its PC can't be used: each state's
// explanation and next step, in place of the library (#845).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { useLocation } from "react-router";
import type {
  AppStatus,
  PeerStatus,
  PeersState,
  PeerView,
} from "@shared/ipc/schema";
import {
  RemoteStateGate,
  RemoteStateScreen,
} from "@/components/RemoteStateScreen";
import { defaultAppStatus } from "@/test/fixtures";
import {
  createTestQueryClient,
  renderWithProviders,
} from "@/test/renderWithProviders";

const mocks = vi.hoisted(() => ({
  appStatus: vi.fn<() => Promise<AppStatus>>(),
  peersGet: vi.fn<() => Promise<PeersState>>(),
  peerCheck: vi.fn<(id: string) => Promise<PeersState>>(),
  peerRemove: vi.fn<(id: string) => Promise<PeersState>>(),
  workspaceSwitch: vi.fn<(id: string) => Promise<void>>(),
  peersChanged: new Set<() => void>(),
}));

vi.mock("@/ipc/client", () => ({
  api: {
    appStatus: () => mocks.appStatus(),
    peersGet: () => mocks.peersGet(),
    peerCheck: (id: string) => mocks.peerCheck(id),
    peerRemove: (id: string) => mocks.peerRemove(id),
    workspaceSwitch: (id: string) => mocks.workspaceSwitch(id),
  },
  events: {
    onPeersChanged: (cb: () => void) => {
      mocks.peersChanged.add(cb);
      return () => mocks.peersChanged.delete(cb);
    },
  },
}));

const STUDY: PeerView = {
  id: "study",
  name: "study-pc",
  status: "offline",
  // 2026-12-01 12:04 UTC
  lastConnectedAt: 1764590640,
  collapsed: false,
  allId: null,
  collections: [],
  workspaces: [{ id: "remote:study:movies", name: "Movies" }],
};

function remote(
  status: PeerStatus,
  shared = true,
): NonNullable<AppStatus["remote"]> {
  return {
    peerId: "study",
    host: "study-pc",
    workspace: "Movies",
    status,
    shared,
  };
}

function remoteStatus(status: PeerStatus): AppStatus {
  return {
    ...defaultAppStatus,
    root: "Movies",
    workspaceId: "remote:study:movies",
    remote: remote(status),
  };
}

function peersState(status: PeerStatus): PeersState {
  return {
    enabled: true,
    encrypted: true,
    thisName: "desk-pc",
    peers: [{ ...STUDY, status }],
  };
}

function Path() {
  const { pathname, search } = useLocation();
  return <span data-testid="path">{pathname + search}</span>;
}

function renderScreen(
  status: PeerStatus,
  peer: PeerView | undefined = STUDY,
  shared = true,
) {
  renderWithProviders(
    <>
      <RemoteStateScreen remote={remote(status, shared)} peer={peer} />
      <Path />
    </>,
  );
}

beforeEach(() => {
  for (const fn of [
    mocks.appStatus,
    mocks.peersGet,
    mocks.peerCheck,
    mocks.peerRemove,
    mocks.workspaceSwitch,
  ])
    fn.mockReset();
  mocks.peersChanged.clear();
  mocks.peersGet.mockResolvedValue(peersState("offline"));
});

describe("RemoteStateScreen", () => {
  it("offline says what to check, offers Try again and names the last connection", async () => {
    mocks.peerCheck.mockResolvedValue(peersState("checking"));
    renderScreen("offline");
    screen.getByRole("heading", { name: "Can't connect to study-pc" });
    screen.getByText(/same network or Tailscale/);
    screen.getByText(/firewall/i);
    screen.getByText(/Last connected:/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(mocks.peerCheck).toHaveBeenCalledWith("study"));
  });

  it("offline says a changed address is fixed by pairing again", async () => {
    renderScreen("offline");
    screen.getByText(/address may have changed/);
    fireEvent.click(screen.getByRole("button", { name: "Pair again" }));
    await screen.findByRole("dialog");
  });

  it("offline without a past connection says so", () => {
    renderScreen("offline", { ...STUDY, lastConnectedAt: null });
    screen.getByText(/Never connected/);
  });

  it("unauthorized offers Pair again and Remove this PC", async () => {
    mocks.peerRemove.mockResolvedValue({ ...peersState("offline"), peers: [] });
    renderScreen("unauthorized");
    screen.getByRole("heading", {
      name: "This PC's access was removed on study-pc",
    });
    screen.getByRole("button", { name: "Pair again" });
    fireEvent.click(screen.getByRole("button", { name: "Remove this PC" }));
    // Asks first, as the rail does.
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() => expect(mocks.peerRemove).toHaveBeenCalledWith("study"));
  });

  it("cert_changed explains a reinstall and offers the same two actions", () => {
    renderScreen("cert_changed");
    screen.getByRole("heading", { name: "study-pc's identity changed" });
    screen.getByText(/reinstalling Meguri/);
    screen.getByRole("button", { name: "Pair again" });
    screen.getByRole("button", { name: "Remove this PC" });
  });

  it("host_old asks to update Meguri on the host", () => {
    renderScreen("host_old");
    screen.getByRole("heading", { name: "Update Meguri on study-pc" });
  });

  it("client_old asks to update this Meguri and opens the update settings", () => {
    renderScreen("client_old");
    screen.getByRole("heading", { name: "Update this Meguri" });
    fireEvent.click(screen.getByRole("button", { name: "Check for updates" }));
    expect(screen.getByTestId("path").textContent).toBe("/settings?tab=app");
  });
});

describe("RemoteStateScreen for a workspace no longer shared", () => {
  const sharing: PeerView = {
    ...STUDY,
    status: "online",
    allId: "remote:study:__all__",
    workspaces: [
      { id: "remote:study:music", name: "Music" },
      { id: "remote:study:photos", name: "Photos" },
    ],
  };

  it("says so and opens one of the workspaces the PC still shares", async () => {
    mocks.workspaceSwitch.mockResolvedValue(undefined);
    mocks.appStatus.mockResolvedValue(defaultAppStatus);
    renderScreen("online", sharing, false);
    screen.getByRole("heading", {
      name: "study-pc no longer shares this workspace",
    });
    screen.getByRole("button", { name: "All on study-pc" });
    fireEvent.click(screen.getByRole("button", { name: "Music" }));
    await waitFor(() =>
      expect(mocks.workspaceSwitch).toHaveBeenCalledWith("remote:study:music"),
    );
  });

  it("offers nothing until the stored PC is loaded", () => {
    renderWithProviders(
      <RemoteStateScreen remote={remote("online", false)} peer={undefined} />,
    );
    screen.getByRole("heading", {
      name: "study-pc no longer shares this workspace",
    });
    expect(screen.queryByText(/shares no workspaces now/)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("offers Remove this PC when the PC shares nothing", () => {
    renderScreen(
      "online",
      { ...STUDY, status: "online", workspaces: [] },
      false,
    );
    screen.getByText(/shares no workspaces now/);
    screen.getByRole("button", { name: "Remove this PC" });
  });
});

describe("RemoteStateGate", () => {
  it("hides the content when the open workspace is no longer shared", async () => {
    mocks.appStatus.mockResolvedValue({
      ...remoteStatus("online"),
      remote: remote("online", false),
    });
    renderWithProviders(
      <RemoteStateGate>
        <p>library</p>
      </RemoteStateGate>,
    );
    await screen.findByRole("heading", {
      name: "study-pc no longer shares this workspace",
    });
    expect(screen.queryByText("library")).toBeNull();
  });

  it("shows the content for a local workspace", async () => {
    mocks.appStatus.mockResolvedValue(defaultAppStatus);
    renderWithProviders(
      <RemoteStateGate>
        <p>library</p>
      </RemoteStateGate>,
    );
    await screen.findByText("library");
  });

  it("checking shows the content, not a screen", async () => {
    mocks.appStatus.mockResolvedValue(remoteStatus("checking"));
    renderWithProviders(
      <RemoteStateGate>
        <p>library</p>
      </RemoteStateGate>,
    );
    await screen.findByText("library");
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("a modal's gate shows nothing: the list under it has the screen", async () => {
    mocks.appStatus.mockResolvedValue(remoteStatus("offline"));
    renderWithProviders(
      <RemoteStateGate quiet>
        <p>history</p>
      </RemoteStateGate>,
    );
    await waitFor(() => expect(mocks.appStatus).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText("history")).toBeNull();
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("offline screen gives way when the host answers", async () => {
    mocks.appStatus.mockResolvedValue(remoteStatus("offline"));
    const qc = createTestQueryClient();
    const invalidate = vi.spyOn(qc, "invalidateQueries");
    renderWithProviders(
      <RemoteStateGate>
        <p>library</p>
      </RemoteStateGate>,
      { queryClient: qc },
    );
    await screen.findByRole("heading", { name: "Can't connect to study-pc" });
    expect(screen.queryByText("library")).toBeNull();

    mocks.appStatus.mockResolvedValue(remoteStatus("online"));
    mocks.peersGet.mockResolvedValue(peersState("online"));
    for (const cb of mocks.peersChanged) cb();

    await screen.findByText("library");
    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ["files_search"] }),
    );
  });
});

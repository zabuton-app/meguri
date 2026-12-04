import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type {
  PeerStatus,
  PeersState,
  PeerView,
  PeerCodeInspection,
  PeerAddResult,
} from "@shared/ipc/schema";
import { renderWithProviders } from "@/test/renderWithProviders";

const peersGet = vi.fn<() => Promise<PeersState>>();
const peersSetEnabled = vi.fn<(enabled: boolean) => Promise<PeersState>>();
const peerRename = vi.fn<(id: string, name: string) => Promise<PeersState>>();
const peerRemove = vi.fn<(id: string) => Promise<PeersState>>();
const peerCheck = vi.fn<(id: string) => Promise<PeersState>>();
const peerCodeInspect = vi.fn<(code: string) => Promise<PeerCodeInspection>>();
const peerAdd = vi.fn<(input: unknown) => Promise<PeerAddResult>>();
const toastError = vi.fn<(message: string) => void>();
vi.mock("@/ipc/client", () => ({
  api: {
    peersGet: () => peersGet(),
    peersSetEnabled: (enabled: boolean) => peersSetEnabled(enabled),
    peerRename: (id: string, name: string) => peerRename(id, name),
    peerRemove: (id: string) => peerRemove(id),
    peerCheck: (id: string) => peerCheck(id),
    peerCodeInspect: (code: string) => peerCodeInspect(code),
    peerAdd: (input: unknown) => peerAdd(input),
  },
  events: { onPeersChanged: () => () => {} },
}));
vi.mock("sonner", () => ({ toast: { error: (m: string) => toastError(m) } }));

const { OtherPcsSection } = await import("@/routes/Settings/OtherPcsSection");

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

const OFF: PeersState = {
  enabled: false,
  encrypted: true,
  thisName: "desk-pc",
  peers: [],
};

beforeEach(() => {
  for (const fn of [
    peersGet,
    peersSetEnabled,
    peerRename,
    peerRemove,
    peerCheck,
    peerCodeInspect,
    peerAdd,
    toastError,
  ])
    fn.mockReset();
});

/** The row of the PC with this name. */
async function row(name: string) {
  const label = await screen.findByText(name, { selector: "span" });
  return label.closest("li") as HTMLElement;
}

describe("OtherPcsSection", () => {
  it("is off by default and the switch calls peersSetEnabled", async () => {
    peersGet.mockResolvedValue(OFF);
    peersSetEnabled.mockResolvedValue({ ...OFF, enabled: true });
    renderWithProviders(<OtherPcsSection />);
    const sw = await screen.findByRole("switch", {
      name: "Connect to other PCs",
    });
    await waitFor(() => expect((sw as HTMLButtonElement).disabled).toBe(false));
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Add a PC" })
        .disabled,
    ).toBe(true);
    fireEvent.click(sw);
    await waitFor(() => expect(peersSetEnabled).toHaveBeenCalledWith(true));
    await waitFor(() =>
      expect(
        screen.getByRole<HTMLButtonElement>("button", { name: "Add a PC" })
          .disabled,
      ).toBe(false),
    );
  });

  it("shows a toast when the switch cannot be changed", async () => {
    peersGet.mockResolvedValue(OFF);
    peersSetEnabled.mockRejectedValue(new Error("boom"));
    renderWithProviders(<OtherPcsSection />);
    const sw = await screen.findByRole("switch", {
      name: "Connect to other PCs",
    });
    await waitFor(() => expect((sw as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(sw);
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Could not change the settings for other PCs",
      ),
    );
  });

  it("a host row per status shows the right text and actions", async () => {
    peersGet.mockResolvedValue({
      ...OFF,
      enabled: true,
      peers: [
        peer("study", "online", {
          workspaces: [
            { id: "remote:study:a", name: "A" },
            { id: "remote:study:b", name: "B" },
          ],
        }),
        peer("laptop", "offline", { lastConnectedAt: 1_700_000_000 }),
        peer("old", "unauthorized"),
        peer("swapped", "cert_changed"),
        peer("stale", "host_old"),
        peer("me-old", "client_old"),
        peer("wait", "checking"),
      ],
    });
    renderWithProviders(<OtherPcsSection />);

    const expectations: [string, RegExp, boolean][] = [
      ["study", /^Online · sharing 2 workspaces$/, false],
      ["laptop", /^Offline · Last connected: .*2023/, false],
      ["old", /^Access was removed$/, true],
      ["swapped", /^Its certificate changed/, true],
      ["stale", /^Update .* on that PC$/, false],
      ["me-old", /^Update .* on this PC$/, false],
      ["wait", /^Checking…$/, false],
    ];
    for (const [name, status, pairAgain] of expectations) {
      const r = within(await row(name));
      expect(r.getByText(status)).toBeTruthy();
      expect(r.getByRole("button", { name: "Rename" })).toBeTruthy();
      expect(r.getByRole("button", { name: "Remove" })).toBeTruthy();
      expect(!!r.queryByRole("button", { name: "Pair again" })).toBe(pairAgain);
    }
  });

  it("Remove asks first, then calls peerRemove", async () => {
    peersGet.mockResolvedValue({
      ...OFF,
      enabled: true,
      peers: [peer("laptop", "online")],
    });
    peerRemove.mockResolvedValue({ ...OFF, enabled: true });
    renderWithProviders(<OtherPcsSection />);
    fireEvent.click(
      within(await row("laptop")).getByRole("button", { name: "Remove" }),
    );
    expect(peerRemove).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(peerRemove).toHaveBeenCalledWith("laptop"));
  });

  it("Rename sends the trimmed name", async () => {
    peersGet.mockResolvedValue({
      ...OFF,
      enabled: true,
      peers: [peer("laptop", "online")],
    });
    peerRename.mockResolvedValue({ ...OFF, enabled: true });
    renderWithProviders(<OtherPcsSection />);
    fireEvent.click(
      within(await row("laptop")).getByRole("button", { name: "Rename" }),
    );
    const field = await screen.findByRole("textbox", { name: "Name" });
    fireEvent.change(field, { target: { value: "   " } });
    const save = screen.getByRole("button", { name: "Save" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(field, { target: { value: "  work laptop " } });
    fireEvent.click(save);
    await waitFor(() =>
      expect(peerRename).toHaveBeenCalledWith("laptop", "work laptop"),
    );
  });

  it("Check again on an offline host calls peerCheck", async () => {
    peersGet.mockResolvedValue({
      ...OFF,
      enabled: true,
      peers: [peer("laptop", "offline")],
    });
    peerCheck.mockResolvedValue({ ...OFF, enabled: true });
    renderWithProviders(<OtherPcsSection />);
    fireEvent.click(
      within(await row("laptop")).getByRole("button", { name: "Check again" }),
    );
    await waitFor(() => expect(peerCheck).toHaveBeenCalledWith("laptop"));
  });

  it("Pair again opens Add a PC for that host", async () => {
    peersGet.mockResolvedValue({
      ...OFF,
      enabled: true,
      peers: [peer("old", "unauthorized")],
    });
    renderWithProviders(<OtherPcsSection />);
    fireEvent.click(
      within(await row("old")).getByRole("button", { name: "Pair again" }),
    );
    expect(
      await screen.findByRole("dialog", { name: "Add a PC" }),
    ).toBeTruthy();
  });

  it("shows the removal note, and the unencrypted note only when tokens are not encrypted", async () => {
    peersGet.mockResolvedValue(OFF);
    const { unmount } = renderWithProviders(<OtherPcsSection />);
    expect(
      await screen.findByText(/does not remove this PC from/),
    ).toBeTruthy();
    expect(screen.queryByText(/without encryption/)).toBeNull();
    unmount();

    peersGet.mockResolvedValue({ ...OFF, encrypted: false });
    renderWithProviders(<OtherPcsSection />);
    expect(await screen.findByText(/without encryption/)).toBeTruthy();
  });
});

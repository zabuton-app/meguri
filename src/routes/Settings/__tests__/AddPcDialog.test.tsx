import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type {
  PeerAddResult,
  PeerCodeInspection,
  PeersState,
} from "@shared/ipc/schema";
import { renderWithProviders } from "@/test/renderWithProviders";

const peersGet = vi.fn<() => Promise<PeersState>>();
const peerCodeInspect = vi.fn<(code: string) => Promise<PeerCodeInspection>>();
const peerAdd =
  vi.fn<
    (input: {
      code: string;
      thisName: string;
      replaceId?: string;
    }) => Promise<PeerAddResult>
  >();
vi.mock("@/ipc/client", () => ({
  api: {
    peersGet: () => peersGet(),
    peerCodeInspect: (code: string) => peerCodeInspect(code),
    peerAdd: (input: { code: string; thisName: string; replaceId?: string }) =>
      peerAdd(input),
  },
  events: { onPeersChanged: () => () => {} },
}));

const { AddPcDialog } = await import("@/routes/Settings/AddPcDialog");

const STATE: PeersState = {
  enabled: true,
  encrypted: true,
  thisName: "desk-pc",
  peers: [],
};
// Made per test: a time left fixed at load would run out in a long run.
const ok = (): Extract<PeerCodeInspection, { ok: true }> => ({
  ok: true,
  name: "study-pc",
  addressCount: 2,
  expiresAt: Date.now() + 8 * 60_000,
  knownPeerId: null,
});

beforeEach(() => {
  for (const fn of [peersGet, peerCodeInspect, peerAdd]) fn.mockReset();
  peersGet.mockResolvedValue(STATE);
});

function open(props: { replaceId?: string } = {}) {
  const onOpenChange = vi.fn<(open: boolean) => void>();
  renderWithProviders(
    <AddPcDialog open onOpenChange={onOpenChange} {...props} />,
  );
  return { onOpenChange };
}

function paste(code: string) {
  fireEvent.change(screen.getByRole("textbox", { name: "Pairing code" }), {
    target: { value: code },
  });
}

const pairButton = () =>
  screen.getByRole<HTMLButtonElement>("button", { name: "Add" });

describe("AddPcDialog", () => {
  it("trims the pasted code", async () => {
    peerCodeInspect.mockResolvedValue(ok());
    open();
    paste("  meguri-pair:abc\n");
    await waitFor(() =>
      expect(peerCodeInspect).toHaveBeenCalledWith("meguri-pair:abc"),
    );
    paste("meguri-pair:\n ab c ");
    await waitFor(() =>
      expect(peerCodeInspect).toHaveBeenLastCalledWith("meguri-pair:abc"),
    );
  });

  it("shows the host, its addresses and the time left", async () => {
    peerCodeInspect.mockResolvedValue(ok());
    open();
    paste("meguri-pair:abc");
    expect(
      await screen.findByText("study-pc · 2 addresses · 8 min left"),
    ).toBeTruthy();
  });

  it.each([
    ["format", /not a pairing code/],
    ["version", /different version/],
    ["expired", /has expired/],
  ] as const)("renders the %s reason", async (reason, text) => {
    peerCodeInspect.mockResolvedValue({ ok: false, reason });
    open();
    paste("meguri-pair:abc");
    expect(await screen.findByText(text)).toBeTruthy();
    expect(pairButton().disabled).toBe(true);
  });

  it("pairs with this PC's name, then closes", async () => {
    peerCodeInspect.mockResolvedValue(ok());
    peerAdd.mockResolvedValue({ ok: true, peerId: "p1" });
    const { onOpenChange } = open();
    const name = screen.getByRole("textbox", { name: "This PC's name" });
    await waitFor(() =>
      expect((name as HTMLInputElement).value).toBe("desk-pc"),
    );
    paste("meguri-pair:abc");
    await screen.findByText(/study-pc ·/);
    fireEvent.click(pairButton());
    await waitFor(() =>
      expect(peerAdd).toHaveBeenCalledWith({
        code: "meguri-pair:abc",
        thisName: "desk-pc",
      }),
    );
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("a known host's code pairs again in place", async () => {
    peerCodeInspect.mockResolvedValue({ ...ok(), knownPeerId: "p9" });
    peerAdd.mockResolvedValue({ ok: true, peerId: "p9" });
    open();
    paste("meguri-pair:abc");
    expect(await screen.findByText(/already paired/)).toBeTruthy();
    fireEvent.click(pairButton());
    await waitFor(() =>
      expect(peerAdd).toHaveBeenCalledWith({
        code: "meguri-pair:abc",
        thisName: "desk-pc",
        replaceId: "p9",
      }),
    );
  });

  it("Pair again keeps the host it was opened for", async () => {
    peerCodeInspect.mockResolvedValue({ ...ok(), knownPeerId: "p9" });
    peerAdd.mockResolvedValue({ ok: true, peerId: "p1" });
    open({ replaceId: "p1" });
    paste("meguri-pair:abc");
    await screen.findByText(/study-pc ·/);
    expect(screen.queryByText(/already paired/)).toBeNull();
    fireEvent.click(pairButton());
    await waitFor(() =>
      expect(peerAdd).toHaveBeenCalledWith(
        expect.objectContaining({ replaceId: "p1" }),
      ),
    );
  });

  it("unreachable shows the tried addresses and Try again pairs again", async () => {
    peerCodeInspect.mockResolvedValue(ok());
    peerAdd.mockResolvedValue({
      ok: false,
      reason: "unreachable",
      tried: ["192.168.1.20", "100.101.102.103"],
    });
    const { onOpenChange } = open();
    paste("meguri-pair:abc");
    await screen.findByText(/study-pc ·/);
    fireEvent.click(pairButton());
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Could not connect to study-pc/);
    expect(alert.textContent).toMatch(/192\.168\.1\.20, 100\.101\.102\.103/);
    expect(alert.textContent).toMatch(/firewall/);
    expect(onOpenChange).not.toHaveBeenCalled();
    peerAdd.mockResolvedValue({ ok: true, peerId: "p1" });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(peerAdd).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it.each([
    ["rejected", /did not accept/],
    ["host_old", /on study-pc is too old/],
    ["client_old", /on this PC is too old/],
    ["expired", /has expired/],
  ] as const)("a %s failure gets its own line", async (reason, text) => {
    peerCodeInspect.mockResolvedValue(ok());
    peerAdd.mockResolvedValue({ ok: false, reason });
    open();
    paste("meguri-pair:abc");
    await screen.findByText(/study-pc ·/);
    fireEvent.click(pairButton());
    expect((await screen.findByRole("alert")).textContent).toMatch(text);
  });
});

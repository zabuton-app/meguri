import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type {
  RemoteAccessState,
  RemoteOpenCodes,
  RemotePairing,
} from "@shared/ipc/schema";
import { renderWithProviders } from "@/test/renderWithProviders";

const remoteAccessGet = vi.fn<() => Promise<RemoteAccessState>>();
const remoteAccessSet =
  vi.fn<(patch: Partial<RemoteAccessState>) => Promise<RemoteAccessState>>();
const remotePairingStart = vi.fn<() => Promise<RemotePairing>>();
const remoteOpenCodes = vi.fn<() => Promise<RemoteOpenCodes>>();
const remoteDeviceRevoke = vi.fn<(id: string) => Promise<RemoteAccessState>>();
const remoteTailscaleCheck = vi.fn<() => Promise<RemoteAccessState>>();
const openUrl = vi.fn<(url: string) => Promise<void>>();
const toastError = vi.fn<(message: string) => void>();
vi.mock("@/ipc/client", () => ({
  api: {
    remoteAccessGet: () => remoteAccessGet(),
    remoteAccessSet: (patch: Partial<RemoteAccessState>) =>
      remoteAccessSet(patch),
    remotePairingStart: () => remotePairingStart(),
    remoteOpenCodes: () => remoteOpenCodes(),
    remoteDeviceRevoke: (id: string) => remoteDeviceRevoke(id),
    remoteTailscaleCheck: () => remoteTailscaleCheck(),
    openUrl: (url: string) => openUrl(url),
    workspacesList: () =>
      Promise.resolve({
        workspaces: [
          { id: "ws-a", path: "/a", label: "Alpha", active: true, emoji: "🎬" },
          { id: "ws-b", path: "/b", label: "Beta", active: false },
        ],
      }),
  },
}));
vi.mock("sonner", () => ({ toast: { error: (m: string) => toastError(m) } }));

const { RemoteAccessSection } =
  await import("@/routes/Settings/RemoteAccessSection");

const OFF: RemoteAccessState = {
  enabled: false,
  tailscaleCert: false,
  tailscale: { reason: "off", name: null, expiresAt: null, message: null },
  port: 47823,
  shareAll: false,
  sharedWorkspaceIds: [],
  listening: [],
  skipped: 0,
  fingerprint: null,
  devices: [],
};
const ON: RemoteAccessState = {
  ...OFF,
  enabled: true,
  listening: [
    { address: "192.168.1.5", error: null, iface: "eth0", tailscale: false },
    {
      address: "100.64.0.9",
      error: "EADDRINUSE",
      iface: "tailscale0",
      tailscale: true,
    },
  ],
  fingerprint: "AB:CD",
  devices: [
    {
      id: "d1",
      name: "Pixel",
      createdAt: 1_700_000_000,
      lastSeenAt: null,
      address: null,
    },
  ],
};

beforeEach(() => {
  for (const fn of [
    remoteAccessGet,
    remoteAccessSet,
    remotePairingStart,
    remoteOpenCodes,
    remoteDeviceRevoke,
    remoteTailscaleCheck,
    openUrl,
    toastError,
  ])
    fn.mockReset();
  remoteAccessGet.mockResolvedValue(OFF);
  remoteOpenCodes.mockResolvedValue({ codes: [] });
});

describe("RemoteAccessSection", () => {
  it("shows the statement and the switch off by default", async () => {
    renderWithProviders(<RemoteAccessSection />);
    expect(
      await screen.findByText(/Nothing is sent to the Meguri project/),
    ).toBeTruthy();
    const toggle = screen.getByRole("switch", { name: "Remote access" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    // Everything else waits for the switch.
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "Pair a phone" })
        .disabled,
    ).toBe(true);
  });

  it("turning on calls remoteAccessSet({ enabled: true })", async () => {
    remoteAccessSet.mockResolvedValue(ON);
    renderWithProviders(<RemoteAccessSection />);
    const toggle = await screen.findByRole("switch", {
      name: "Remote access",
    });
    await waitFor(() => expect(toggle.hasAttribute("disabled")).toBe(false));
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(remoteAccessSet).toHaveBeenCalledWith({ enabled: true }),
    );
  });

  it("checking a workspace saves the shared list", async () => {
    remoteAccessGet.mockResolvedValue(ON);
    remoteAccessSet.mockResolvedValue({ ...ON, sharedWorkspaceIds: ["ws-b"] });
    renderWithProviders(<RemoteAccessSection />);
    fireEvent.click(await screen.findByRole("checkbox", { name: /Beta/ }));
    await waitFor(() =>
      expect(remoteAccessSet).toHaveBeenCalledWith({
        sharedWorkspaceIds: ["ws-b"],
      }),
    );
  });

  it("share all saves shareAll", async () => {
    remoteAccessGet.mockResolvedValue(ON);
    remoteAccessSet.mockResolvedValue({ ...ON, shareAll: true });
    renderWithProviders(<RemoteAccessSection />);
    const toggle = await screen.findByRole("switch", {
      name: "Share all workspaces",
    });
    await waitFor(() => expect(toggle.hasAttribute("disabled")).toBe(false));
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(remoteAccessSet).toHaveBeenCalledWith({ shareAll: true }),
    );
  });

  it("share all shows every workspace checked and disabled", async () => {
    remoteAccessGet.mockResolvedValue({ ...ON, shareAll: true });
    renderWithProviders(<RemoteAccessSection />);
    for (const name of [/Alpha/, /Beta/]) {
      const box = await screen.findByRole("checkbox", { name });
      expect((box as HTMLInputElement).checked).toBe(true);
      expect((box as HTMLInputElement).disabled).toBe(true);
    }
  });

  it("the checkboxes show the saved list when share all is off", async () => {
    remoteAccessGet.mockResolvedValue({ ...ON, sharedWorkspaceIds: ["ws-b"] });
    renderWithProviders(<RemoteAccessSection />);
    const alpha = await screen.findByRole("checkbox", { name: /Alpha/ });
    const beta = await screen.findByRole("checkbox", { name: /Beta/ });
    expect((alpha as HTMLInputElement).checked).toBe(false);
    expect((beta as HTMLInputElement).checked).toBe(true);
    expect((beta as HTMLInputElement).disabled).toBe(false);
  });

  it("saves the port on blur", async () => {
    remoteAccessGet.mockResolvedValue(ON);
    remoteAccessSet.mockResolvedValue({ ...ON, port: 50000 });
    renderWithProviders(<RemoteAccessSection />);
    const input = await screen.findByRole("spinbutton");
    await waitFor(() =>
      expect((input as HTMLInputElement).value).toBe("47823"),
    );
    fireEvent.change(input, { target: { value: "50000" } });
    fireEvent.blur(input);
    await waitFor(() =>
      expect(remoteAccessSet).toHaveBeenCalledWith({ port: 50000 }),
    );
  });

  it("lists the addresses with their errors", async () => {
    remoteAccessGet.mockResolvedValue(ON);
    renderWithProviders(<RemoteAccessSection />);
    expect(await screen.findByText("192.168.1.5")).toBeTruthy();
    expect(screen.getByText(/EADDRINUSE/)).toBeTruthy();
  });

  it("shows the open QR without a button while on, Tailscale first", async () => {
    remoteAccessGet.mockResolvedValue(ON);
    remoteOpenCodes.mockResolvedValue({
      codes: [
        {
          address: "192.168.1.5",
          url: "https://192.168.1.5:47823/",
          qr: "data:image/png;base64,lan",
          tailscale: false,
          trusted: false,
          iface: null,
        },
        {
          address: "100.64.0.9",
          url: "https://100.64.0.9:47823/",
          qr: "data:image/png;base64,ts",
          tailscale: true,
          trusted: false,
          iface: null,
        },
      ],
    });
    renderWithProviders(<RemoteAccessSection />);
    const img = await screen.findByRole<HTMLImageElement>("img", {
      name: "QR code to open your library at 100.64.0.9",
    });
    expect(img.getAttribute("src")).toBe("data:image/png;base64,ts");
    expect(screen.getByText("https://100.64.0.9:47823/")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /Open on a phone/ }),
    ).toBeNull();
  });

  it("one open code needs no address picker", async () => {
    remoteAccessGet.mockResolvedValue(ON);
    remoteOpenCodes.mockResolvedValue({
      codes: [
        {
          address: "192.168.1.5",
          url: "https://192.168.1.5:47823/",
          qr: "data:image/png;base64,lan",
          tailscale: false,
          trusted: false,
          iface: null,
        },
      ],
    });
    renderWithProviders(<RemoteAccessSection />);
    expect(await screen.findByText("https://192.168.1.5:47823/")).toBeTruthy();
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("shows nothing for the open QR when the codes cannot be had", async () => {
    remoteAccessGet.mockResolvedValue(ON);
    remoteOpenCodes.mockRejectedValue(new Error("not listening"));
    renderWithProviders(<RemoteAccessSection />);
    await waitFor(() => expect(remoteOpenCodes).toHaveBeenCalled());
    expect(screen.queryByText("Open on a phone")).toBeNull();
  });

  it("shows no open QR while off", async () => {
    renderWithProviders(<RemoteAccessSection />);
    await screen.findByRole("switch", { name: "Remote access" });
    expect(screen.queryByText("Open on a phone")).toBeNull();
    expect(remoteOpenCodes).not.toHaveBeenCalled();
  });

  it("Pair a phone shows the QR and the fingerprint", async () => {
    remoteAccessGet.mockResolvedValue(ON);
    remotePairingStart.mockResolvedValue({
      expiresAt: Date.now() + 300_000,
      fingerprint: "AB:CD:EF",
      codes: [
        {
          address: "192.168.1.5",
          url: "https://192.168.1.5:47823/#s",
          qr: "data:image/png;base64,LAN",
          tailscale: false,
          trusted: false,
          iface: null,
        },
        {
          address: "100.64.0.9",
          url: "https://100.64.0.9:47823/#s",
          qr: "data:image/png;base64,TS",
          tailscale: true,
          trusted: false,
          iface: null,
        },
      ],
    });
    renderWithProviders(<RemoteAccessSection />);
    const button = await screen.findByRole("button", { name: "Pair a phone" });
    await waitFor(() =>
      expect((button as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.click(button);
    const qr = await screen.findByRole("img", { name: /QR/ });
    // Tailscale first.
    expect(qr.getAttribute("src")).toBe("data:image/png;base64,TS");
    expect(screen.getByText("AB:CD:EF")).toBeTruthy();
    expect(screen.getByText(/warn about the certificate once/)).toBeTruthy();
  });

  it("shows the stored Unix seconds as the right year", async () => {
    remoteAccessGet.mockResolvedValue({
      ...ON,
      devices: [
        ...ON.devices,
        {
          id: "d2",
          name: "Galaxy",
          createdAt: 1_700_000_000,
          lastSeenAt: 1_700_100_000,
          address: null,
        },
      ],
    });
    renderWithProviders(<RemoteAccessSection />);
    await screen.findByText("Galaxy");
    const text = document.body.textContent ?? "";
    expect(text).not.toContain("1970");
    expect(text.match(/2023/g)).toHaveLength(3);
  });

  it("turning off and on again does not bring back the old QR", async () => {
    remoteAccessGet.mockResolvedValue(ON);
    remotePairingStart.mockResolvedValue({
      expiresAt: Date.now() + 300_000,
      fingerprint: "AB:CD:EF",
      codes: [
        {
          address: "192.168.1.5",
          url: "https://192.168.1.5:47823/#s",
          qr: "data:image/png;base64,LAN",
          tailscale: false,
          trusted: false,
          iface: null,
        },
      ],
    });
    renderWithProviders(<RemoteAccessSection />);
    const button = await screen.findByRole("button", { name: "Pair a phone" });
    await waitFor(() =>
      expect((button as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.click(button);
    await screen.findByRole("img", { name: /QR/ });

    remoteAccessSet.mockResolvedValueOnce(OFF).mockResolvedValueOnce(ON);
    const toggle = screen.getByRole("switch", { name: "Remote access" });
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(screen.queryByRole("img", { name: /QR/ })).toBeNull(),
    );
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(toggle.getAttribute("aria-checked")).toBe("true"),
    );
    expect(screen.queryByRole("img", { name: /QR/ })).toBeNull();
  });

  it("reports a failed pairing and refetches", async () => {
    remoteAccessGet.mockResolvedValue(ON);
    remotePairingStart.mockRejectedValue(new Error("nothing is listening"));
    renderWithProviders(<RemoteAccessSection />);
    const button = await screen.findByRole("button", { name: "Pair a phone" });
    await waitFor(() =>
      expect((button as HTMLButtonElement).disabled).toBe(false),
    );
    const before = remoteAccessGet.mock.calls.length;
    fireEvent.click(button);
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    await waitFor(() =>
      expect(remoteAccessGet.mock.calls.length).toBeGreaterThan(before),
    );
  });

  it("Revoke asks first, then calls remoteDeviceRevoke", async () => {
    remoteAccessGet.mockResolvedValue(ON);
    remoteDeviceRevoke.mockResolvedValue({ ...ON, devices: [] });
    renderWithProviders(<RemoteAccessSection />);
    expect(await screen.findByText("Pixel")).toBeTruthy();
    expect(screen.getByText(/Never/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    expect(remoteDeviceRevoke).not.toHaveBeenCalled();
    await screen.findByText(/disconnected right away/);
    const buttons = screen.getAllByRole("button", { name: "Revoke" });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(remoteDeviceRevoke).toHaveBeenCalledWith("d1"));
  });

  it("a device can be revoked while remote access is off", async () => {
    remoteAccessGet.mockResolvedValue({ ...ON, enabled: false });
    renderWithProviders(<RemoteAccessSection />);
    expect(await screen.findByText("Pixel")).toBeTruthy();
    const button = screen.getByRole("button", { name: "Revoke" });
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  describe("Tailscale certificate", () => {
    const TS_ON: RemoteAccessState = { ...ON, tailscaleCert: true };
    const withStatus = (
      tailscale: Partial<RemoteAccessState["tailscale"]>,
    ): RemoteAccessState => ({
      ...TS_ON,
      tailscale: {
        reason: "waiting",
        name: null,
        expiresAt: null,
        message: null,
        ...tailscale,
      },
    });

    it("the switch saves tailscaleCert, also while remote access is off", async () => {
      remoteAccessSet.mockResolvedValue({ ...OFF, tailscaleCert: true });
      renderWithProviders(<RemoteAccessSection />);
      const toggle = await screen.findByRole("switch", {
        name: "Use Tailscale's HTTPS certificate",
      });
      await waitFor(() => expect(toggle.hasAttribute("disabled")).toBe(false));
      fireEvent.click(toggle);
      await waitFor(() =>
        expect(remoteAccessSet).toHaveBeenCalledWith({ tailscaleCert: true }),
      );
    });

    it("says the names go into public certificate logs and links the docs", async () => {
      renderWithProviders(<RemoteAccessSection />);
      expect(await screen.findByText(/public certificate logs/)).toBeTruthy();
      fireEvent.click(
        screen.getByRole("button", { name: /Enabling HTTPS on Tailscale/ }),
      );
      expect(openUrl).toHaveBeenCalledWith(
        "https://tailscale.com/kb/1153/enabling-https",
      );
    });

    it("shows no status or Check again while the switch is off", async () => {
      remoteAccessGet.mockResolvedValue(ON);
      renderWithProviders(<RemoteAccessSection />);
      await screen.findByRole("switch", {
        name: "Use Tailscale's HTTPS certificate",
      });
      expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
    });

    it("in use shows the name and the expiry date", async () => {
      remoteAccessGet.mockResolvedValue(
        withStatus({
          reason: "in-use",
          name: "arch-desk.taila770d4.ts.net",
          expiresAt: Date.UTC(2027, 2, 1),
        }),
      );
      renderWithProviders(<RemoteAccessSection />);
      const line = await screen.findByText(/arch-desk\.taila770d4\.ts\.net/);
      expect(line.textContent).toMatch(/2027/);
      expect(
        screen.getByText(/pair it once more through the name/),
      ).toBeTruthy();
    });

    it("in use with a failed refresh also shows the error", async () => {
      remoteAccessGet.mockResolvedValue(
        withStatus({
          reason: "in-use",
          name: "arch-desk.taila770d4.ts.net",
          expiresAt: Date.UTC(2027, 2, 1),
          message: "connection refused",
        }),
      );
      renderWithProviders(<RemoteAccessSection />);
      expect(await screen.findByText(/connection refused/)).toBeTruthy();
    });

    it.each([
      ["not-found", /Tailscale was not found/],
      ["not-connected", /not connected to a tailnet/],
      ["https-disabled", /HTTPS certificates are not enabled/],
    ] as const)("%s shows its reason", async (reason, text) => {
      remoteAccessGet.mockResolvedValue(withStatus({ reason }));
      renderWithProviders(<RemoteAccessSection />);
      expect(await screen.findByText(text)).toBeTruthy();
    });

    it("waiting says it starts with remote access while that is off", async () => {
      remoteAccessGet.mockResolvedValue({
        ...withStatus({ reason: "waiting" }),
        enabled: false,
      });
      renderWithProviders(<RemoteAccessSection />);
      expect(
        await screen.findByText(/Starts when remote access is on/),
      ).toBeTruthy();
    });

    it("not permitted shows the operator command as text to copy", async () => {
      remoteAccessGet.mockResolvedValue(
        withStatus({ reason: "not-permitted", message: "Access denied" }),
      );
      renderWithProviders(<RemoteAccessSection />);
      const cmd = await screen.findByText(
        "sudo tailscale set --operator=$USER",
      );
      expect(cmd.className).toMatch(/select-text/);
    });

    it("another error shows its message", async () => {
      remoteAccessGet.mockResolvedValue(
        withStatus({ reason: "error", message: "something broke" }),
      );
      renderWithProviders(<RemoteAccessSection />);
      expect(await screen.findByText(/something broke/)).toBeTruthy();
    });

    it("Check again calls the channel and shows the result", async () => {
      remoteAccessGet.mockResolvedValue(
        withStatus({ reason: "https-disabled" }),
      );
      remoteTailscaleCheck.mockResolvedValue(
        withStatus({
          reason: "in-use",
          name: "arch-desk.taila770d4.ts.net",
          expiresAt: Date.UTC(2027, 2, 1),
        }),
      );
      renderWithProviders(<RemoteAccessSection />);
      fireEvent.click(
        await screen.findByRole("button", { name: "Check again" }),
      );
      await waitFor(() => expect(remoteTailscaleCheck).toHaveBeenCalledOnce());
      expect(
        await screen.findByText(/arch-desk\.taila770d4\.ts\.net/),
      ).toBeTruthy();
    });

    it("the open QR is asked for again once the certificate is in use", async () => {
      remoteAccessGet.mockResolvedValue(
        withStatus({ reason: "https-disabled" }),
      );
      remoteTailscaleCheck.mockResolvedValue(
        withStatus({
          reason: "in-use",
          name: "arch-desk.taila770d4.ts.net",
          expiresAt: Date.UTC(2027, 2, 1),
        }),
      );
      renderWithProviders(<RemoteAccessSection />);
      await waitFor(() => expect(remoteOpenCodes).toHaveBeenCalledOnce());
      fireEvent.click(
        await screen.findByRole("button", { name: "Check again" }),
      );
      await waitFor(() => expect(remoteOpenCodes).toHaveBeenCalledTimes(2));
    });

    it("a trusted pairing code shows no fingerprint or warning", async () => {
      remoteAccessGet.mockResolvedValue(ON);
      remotePairingStart.mockResolvedValue({
        expiresAt: Date.now() + 300_000,
        fingerprint: "AB:CD:EF",
        codes: [
          {
            address: "arch-desk.taila770d4.ts.net",
            url: "https://arch-desk.taila770d4.ts.net:47823/pair#s",
            qr: "data:image/png;base64,TS",
            tailscale: true,
            trusted: true,
            iface: null,
          },
          {
            address: "192.168.1.5",
            url: "https://192.168.1.5:47823/pair#s",
            qr: "data:image/png;base64,LAN",
            tailscale: false,
            trusted: false,
            iface: null,
          },
        ],
      });
      renderWithProviders(<RemoteAccessSection />);
      const button = await screen.findByRole("button", {
        name: "Pair a phone",
      });
      await waitFor(() =>
        expect((button as HTMLButtonElement).disabled).toBe(false),
      );
      fireEvent.click(button);
      await screen.findByRole("img", { name: /QR/ });
      expect(screen.queryByText("AB:CD:EF")).toBeNull();
      expect(screen.queryByText(/warn about the certificate/)).toBeNull();
    });
  });
});

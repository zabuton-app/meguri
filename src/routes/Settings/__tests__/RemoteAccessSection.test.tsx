import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import type {
  PeersState,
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
const peersGet = vi.fn<() => Promise<PeersState>>();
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
    peersGet: () => peersGet(),
    workspacesList: () =>
      Promise.resolve({
        workspaces: [
          { id: "ws-a", path: "/a", label: "Alpha", active: true, emoji: "🎬" },
          { id: "ws-b", path: "/b", label: "Beta", active: false },
        ],
      }),
  },
  events: { onPeersChanged: () => () => {} },
}));
vi.mock("sonner", () => ({ toast: { error: (m: string) => toastError(m) } }));

const { RemoteAccessSection } =
  await import("@/routes/Settings/RemoteAccessSection");

const OFF: RemoteAccessState = {
  enabled: false,
  tailscaleCert: false,
  playbackControl: false,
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
      lastAddress: null,
      address: null,
      kind: "phone" as const,
    },
  ],
};

const PC = "3f2b8c1e-9a4d-4e6f-8b1a-2c3d4e5f6a7b";
const NO_PCS: PeersState = {
  enabled: false,
  encrypted: true,
  thisName: "me",
  peers: [],
};
const WITH_PC: PeersState = {
  ...NO_PCS,
  enabled: true,
  peers: [
    {
      id: PC,
      name: "study-pc",
      status: "online",
      lastConnectedAt: null,
      collapsed: false,
      allId: null,
      workspaces: [
        { id: `remote:${PC}:ab12`, name: "Movies", emoji: "🍿" },
        { id: `remote:${PC}:cd34`, name: "Music" },
      ],
      collections: [],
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
    peersGet,
  ])
    fn.mockReset();
  peersGet.mockResolvedValue(NO_PCS);
  remoteAccessGet.mockResolvedValue(OFF);
  remoteOpenCodes.mockResolvedValue({ codes: [] });
});

type Code = RemotePairing["codes"][number];
const code = (address: string, over: Partial<Code> = {}): Code => ({
  address,
  url: `https://${address}:47823/`,
  qr: `data:image/png;base64,${address}`,
  tailscale: false,
  trusted: false,
  iface: "eth0",
  ...over,
});
const LAN = code("192.168.1.5");
const TS = code("100.64.0.9", { tailscale: true, iface: "tailscale0" });
const pairingOf = (...codes: Code[]): RemotePairing => ({
  expiresAt: Date.now() + 300_000,
  fingerprint: "AB:CD:EF",
  codes: codes.map((c) => ({ ...c, url: `${c.url}pair#s` })),
});
const openAdvanced = async () =>
  fireEvent.click(await screen.findByRole("button", { name: "Advanced" }));
const showQr = async () => {
  const button = await screen.findByRole("button", { name: "Show QR code" });
  fireEvent.click(button);
};

describe("RemoteAccessSection", () => {
  it("shows the statement and the switch off by default", async () => {
    renderWithProviders(<RemoteAccessSection />);
    expect(
      await screen.findByText(/Nothing is sent to the Meguri project/),
    ).toBeTruthy();
    const toggle = screen.getByRole("switch", { name: "Remote access" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    // Connecting a phone waits for the switch.
    expect(screen.queryByText("Connect a phone")).toBeNull();
    expect(remoteOpenCodes).not.toHaveBeenCalled();
  });

  it("names the edits a paired phone can make", async () => {
    renderWithProviders(<RemoteAccessSection />);
    expect(
      await screen.findByText(
        "Paired phones can edit Watch Later, favorites and ratings in the shared workspaces. What they open and play is added to this PC's history.",
      ),
    ).toBeTruthy();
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

  it("shows a chip per network it listens on, the Tailscale name when in use", async () => {
    remoteAccessGet.mockResolvedValue({
      ...ON,
      listening: [
        {
          address: "100.64.0.9",
          error: null,
          iface: "tailscale0",
          tailscale: true,
        },
        {
          address: "fd7a::9",
          error: null,
          iface: "tailscale0",
          tailscale: true,
        },
        {
          address: "192.168.1.5",
          error: null,
          iface: "eth0",
          tailscale: false,
        },
        {
          address: "10.0.0.2",
          error: "EADDRINUSE",
          iface: "eth1",
          tailscale: false,
        },
      ],
      tailscale: {
        reason: "in-use",
        name: "pc.tail.ts.net",
        expiresAt: Date.UTC(2027, 2, 1),
        message: null,
      },
    });
    renderWithProviders(<RemoteAccessSection />);
    const list = await screen.findByRole("list", {
      name: "Listening addresses",
    });
    expect(
      [...list.querySelectorAll("li")].map((li) => li.textContent),
    ).toEqual(["Tailscale · pc.tail.ts.net", "192.168.1.5"]);
  });

  it("an interface with only IPv6 still gets its chip", async () => {
    remoteAccessGet.mockResolvedValue({
      ...ON,
      listening: [
        { address: "fd00::5", error: null, iface: "eth1", tailscale: false },
        {
          address: "192.168.1.5",
          error: null,
          iface: "eth0",
          tailscale: false,
        },
        { address: "fd00::6", error: null, iface: "eth0", tailscale: false },
      ],
    });
    renderWithProviders(<RemoteAccessSection />);
    const list = await screen.findByRole("list", {
      name: "Listening addresses",
    });
    expect(
      [...list.querySelectorAll("li")].map((li) => li.textContent),
    ).toEqual(["fd00::5", "192.168.1.5"]);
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

  it("the playback switch is off by default and saves playbackControl", async () => {
    remoteAccessGet.mockResolvedValue(ON);
    remoteAccessSet.mockResolvedValue({ ...ON, playbackControl: true });
    renderWithProviders(<RemoteAccessSection />);
    const toggle = await screen.findByRole("switch", {
      name: "Let phones control playback",
    });
    await waitFor(() => expect(toggle.hasAttribute("disabled")).toBe(false));
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(remoteAccessSet).toHaveBeenCalledWith({ playbackControl: true }),
    );
    await waitFor(() =>
      expect(toggle.getAttribute("aria-checked")).toBe("true"),
    );
  });

  it("the playback switch waits for remote access to be on", async () => {
    remoteAccessGet.mockResolvedValue(OFF);
    renderWithProviders(<RemoteAccessSection />);
    const toggle = await screen.findByRole("switch", {
      name: "Let phones control playback",
    });
    expect(toggle.hasAttribute("disabled")).toBe(true);
  });

  it("share all shows every workspace checked and disabled", async () => {
    remoteAccessGet.mockResolvedValue({ ...ON, shareAll: true });
    renderWithProviders(<RemoteAccessSection />);
    for (const name of [/Alpha/, /Beta/]) {
      const box = await screen.findByRole("checkbox", { name });
      expect((box as HTMLInputElement).checked).toBe(true);
      expect((box as HTMLInputElement).disabled).toBe(true);
    }
    expect(screen.getByText(/Includes workspaces you add later/)).toBeTruthy();
  });

  it("notes that collections show only shared files", async () => {
    remoteAccessGet.mockResolvedValue(ON);
    renderWithProviders(<RemoteAccessSection />);
    expect(
      await screen.findByText(
        /Collections and Watch Later show only their files from shared workspaces/,
      ),
    ).toBeTruthy();
  });

  it("lists a PC's workspaces under its name and saves the remote ID", async () => {
    peersGet.mockResolvedValue(WITH_PC);
    remoteAccessGet.mockResolvedValue(ON);
    remoteAccessSet.mockResolvedValue(ON);
    renderWithProviders(<RemoteAccessSection />);
    expect(await screen.findByText("study-pc")).toBeTruthy();
    expect(
      screen.getByText(/Phones also see the workspaces of the PCs/),
    ).toBeTruthy();
    fireEvent.click(await screen.findByRole("checkbox", { name: /Music/ }));
    await waitFor(() =>
      expect(remoteAccessSet).toHaveBeenCalledWith({
        sharedWorkspaceIds: [`remote:${PC}:cd34`],
      }),
    );
  });

  it("shows a PC's checked workspaces from the saved list", async () => {
    peersGet.mockResolvedValue(WITH_PC);
    remoteAccessGet.mockResolvedValue({
      ...ON,
      sharedWorkspaceIds: [`remote:${PC}:ab12`],
    });
    renderWithProviders(<RemoteAccessSection />);
    const movies = await screen.findByRole("checkbox", { name: /Movies/ });
    expect((movies as HTMLInputElement).checked).toBe(true);
    const music = screen.getByRole<HTMLInputElement>("checkbox", {
      name: /Music/,
    });
    expect(music.checked).toBe(false);
  });

  it("with share all, a PC's workspaces are checked and disabled", async () => {
    peersGet.mockResolvedValue(WITH_PC);
    remoteAccessGet.mockResolvedValue({ ...ON, shareAll: true });
    renderWithProviders(<RemoteAccessSection />);
    const box = await screen.findByRole("checkbox", { name: /Music/ });
    expect((box as HTMLInputElement).checked).toBe(true);
    expect((box as HTMLInputElement).disabled).toBe(true);
  });

  it("shows no PC heading while connecting to other PCs is off", async () => {
    peersGet.mockResolvedValue({ ...WITH_PC, enabled: false });
    remoteAccessGet.mockResolvedValue(ON);
    renderWithProviders(<RemoteAccessSection />);
    await screen.findByRole("checkbox", { name: /Beta/ });
    await waitFor(() => expect(peersGet).toHaveBeenCalled());
    expect(screen.queryByText("study-pc")).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /Music/ })).toBeNull();
    expect(screen.queryByText(/Phones also see/)).toBeNull();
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

  describe("connecting a phone", () => {
    beforeEach(() => {
      remoteAccessGet.mockResolvedValue(ON);
      remoteOpenCodes.mockResolvedValue({ codes: [LAN, TS] });
    });

    it("offers each address as a choice, Tailscale first and recommended", async () => {
      renderWithProviders(<RemoteAccessSection />);
      const radios = await screen.findAllByRole("radio");
      expect(radios.map((r) => r.closest("label")?.textContent)).toEqual([
        expect.stringMatching(/^TailscaleRecommended100\.64\.0\.9/),
        expect.stringMatching(/^Home network192\.168\.1\.5 · eth0/),
      ]);
      expect((radios[0] as HTMLInputElement).checked).toBe(true);
    });

    it("pairing shows no code until asked, then the picked address's code and fingerprint", async () => {
      remotePairingStart.mockResolvedValue(pairingOf(LAN, TS));
      renderWithProviders(<RemoteAccessSection />);
      await screen.findAllByRole("radio");
      expect(screen.queryByRole("img", { name: /QR/ })).toBeNull();
      await showQr();
      const qr = await screen.findByRole("img", {
        name: "QR code for 100.64.0.9",
      });
      expect(qr.getAttribute("src")).toBe("data:image/png;base64,100.64.0.9");
      expect(screen.getByText("AB:CD:EF")).toBeTruthy();
      expect(screen.getByText(/warn about the certificate once/)).toBeTruthy();
      expect(screen.getByText(/Expires in/)).toBeTruthy();
      // The secret is in the code, never on screen.
      expect(document.body.textContent).not.toContain("#s");

      fireEvent.click(screen.getByRole("radio", { name: /Home network/ }));
      expect(
        (
          await screen.findByRole("img", { name: "QR code for 192.168.1.5" })
        ).getAttribute("src"),
      ).toBe("data:image/png;base64,192.168.1.5");
    });

    it("opening on a paired phone shows the app's code at once", async () => {
      renderWithProviders(<RemoteAccessSection />);
      fireEvent.click(
        await screen.findByRole("button", { name: "Open on a paired phone" }),
      );
      const qr = await screen.findByRole("img", {
        name: "QR code for 100.64.0.9",
      });
      expect(qr.getAttribute("src")).toBe("data:image/png;base64,100.64.0.9");
      expect(screen.getByText("https://100.64.0.9:47823/")).toBeTruthy();
      expect(remotePairingStart).not.toHaveBeenCalled();
    });

    it("a trusted pairing code shows no fingerprint or warning", async () => {
      const name = code("pc.tail.ts.net", {
        tailscale: true,
        trusted: true,
        iface: null,
      });
      remoteOpenCodes.mockResolvedValue({ codes: [name, LAN] });
      remotePairingStart.mockResolvedValue(pairingOf(name, LAN));
      renderWithProviders(<RemoteAccessSection />);
      expect(await screen.findByText(/No certificate warning/)).toBeTruthy();
      await showQr();
      await screen.findByRole("img", { name: /QR/ });
      expect(screen.queryByText("AB:CD:EF")).toBeNull();
      expect(screen.queryByText(/warn about the certificate once/)).toBeNull();
    });

    it("picks the Tailscale certificate's name first, and says nothing more", async () => {
      const name = code("pc.tail.ts.net", {
        tailscale: true,
        trusted: true,
        iface: null,
      });
      remoteOpenCodes.mockResolvedValue({ codes: [LAN, name] });
      remotePairingStart.mockResolvedValue(pairingOf(LAN, name));
      renderWithProviders(<RemoteAccessSection />);
      const radios = await screen.findAllByRole("radio");
      expect((radios[0] as HTMLInputElement).checked).toBe(true);
      expect(radios[0].closest("label")?.textContent).toContain(
        "pc.tail.ts.net",
      );
      await showQr();
      expect(
        await screen.findByRole("img", { name: "QR code for pc.tail.ts.net" }),
      ).toBeTruthy();
      expect(screen.queryByText(/is safer/)).toBeNull();
    });

    it("without the Tailscale certificate, pairing says what is safer", async () => {
      renderWithProviders(<RemoteAccessSection />);
      expect(
        await screen.findByText(
          "Pairing through the Tailscale certificate, or on a network you trust, is safer.",
        ),
      ).toBeTruthy();
      fireEvent.click(
        screen.getByRole("button", { name: "Open on a paired phone" }),
      );
      expect(screen.queryByText(/is safer/)).toBeNull();
    });

    it("turning off and on again does not bring back the old code", async () => {
      remotePairingStart.mockResolvedValue(pairingOf(LAN, TS));
      renderWithProviders(<RemoteAccessSection />);
      await showQr();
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
      await screen.findByRole("button", { name: "Show QR code" });
      expect(screen.queryByRole("img", { name: /QR/ })).toBeNull();
    });

    it("reports a failed pairing and refetches", async () => {
      remotePairingStart.mockRejectedValue(new Error("nothing is listening"));
      renderWithProviders(<RemoteAccessSection />);
      await screen.findAllByRole("radio");
      const before = remoteAccessGet.mock.calls.length;
      await showQr();
      await waitFor(() => expect(toastError).toHaveBeenCalled());
      await waitFor(() =>
        expect(remoteAccessGet.mock.calls.length).toBeGreaterThan(before),
      );
    });

    it("says so when the addresses cannot be had, and asks again on retry", async () => {
      remoteOpenCodes.mockRejectedValueOnce(new Error("not listening"));
      renderWithProviders(<RemoteAccessSection />);
      expect(
        await screen.findByText(/Could not get the addresses/),
      ).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findAllByRole("radio")).toHaveLength(2);
    });

    it("an expired pairing code gives way to the button again", async () => {
      remotePairingStart.mockResolvedValue({
        ...pairingOf(LAN, TS),
        expiresAt: Date.now() + 1500,
      });
      renderWithProviders(<RemoteAccessSection />);
      await showQr();
      await screen.findByRole("img", { name: /QR/ });
      expect(
        await screen.findByRole(
          "button",
          { name: "Show QR code" },
          { timeout: 4000 },
        ),
      ).toBeTruthy();
      expect(screen.queryByRole("img", { name: /QR/ })).toBeNull();
    });

    it("a new port drops the pairing code made for the old one", async () => {
      remotePairingStart.mockResolvedValue(pairingOf(LAN, TS));
      remoteAccessSet.mockResolvedValue({ ...ON, port: 50000 });
      renderWithProviders(<RemoteAccessSection />);
      await showQr();
      await screen.findByRole("img", { name: /QR/ });
      await openAdvanced();
      const input = screen.getByRole("spinbutton");
      fireEvent.change(input, { target: { value: "50000" } });
      fireEvent.blur(input);
      expect(
        await screen.findByRole("button", { name: "Show QR code" }),
      ).toBeTruthy();
    });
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
          lastAddress: null,
          address: null,
          kind: "phone" as const,
        },
      ],
    });
    renderWithProviders(<RemoteAccessSection />);
    await screen.findByText("Galaxy");
    const text = document.body.textContent ?? "";
    expect(text).not.toContain("1970");
    expect(text.match(/2023/g)).toHaveLength(3);
  });

  it("names the address a device paired through", async () => {
    remoteAccessGet.mockResolvedValue({
      ...ON,
      devices: [{ ...ON.devices[0], address: "pc.tail.ts.net" }],
    });
    renderWithProviders(<RemoteAccessSection />);
    expect(
      await screen.findByText(/Paired through pc\.tail\.ts\.net/),
    ).toBeTruthy();
  });

  it("names the address a device last connected from", async () => {
    remoteAccessGet.mockResolvedValue({
      ...ON,
      devices: [
        {
          ...ON.devices[0],
          lastSeenAt: 1_700_100_000,
          lastAddress: "100.101.102.103",
        },
      ],
    });
    renderWithProviders(<RemoteAccessSection />);
    expect(
      await screen.findByText(/Last connected from 100\.101\.102\.103, .*2023/),
    ).toBeTruthy();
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

  describe("Advanced", () => {
    it("is folded until opened", async () => {
      remoteAccessGet.mockResolvedValue(ON);
      renderWithProviders(<RemoteAccessSection />);
      const button = await screen.findByRole("button", { name: "Advanced" });
      expect(button.getAttribute("aria-expanded")).toBe("false");
      expect(screen.queryByRole("spinbutton")).toBeNull();
      fireEvent.click(button);
      expect(button.getAttribute("aria-expanded")).toBe("true");
      expect(screen.getByRole("spinbutton")).toBeTruthy();
    });

    it("saves the port on blur", async () => {
      remoteAccessGet.mockResolvedValue(ON);
      remoteAccessSet.mockResolvedValue({ ...ON, port: 50000 });
      renderWithProviders(<RemoteAccessSection />);
      await openAdvanced();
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

    it("lists the addresses by network and interface, with errors and the skipped count", async () => {
      remoteAccessGet.mockResolvedValue({ ...ON, skipped: 22 });
      renderWithProviders(<RemoteAccessSection />);
      await openAdvanced();
      const rows = (await screen.findAllByRole("row")).slice(1);
      expect(rows.map((r) => r.textContent)).toEqual([
        "Home networketh0192.168.1.5",
        "Tailscaletailscale0100.64.0.9EADDRINUSE",
      ]);
      expect(screen.getByText(/22 addresses on virtual networks/)).toBeTruthy();
    });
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
      await openAdvanced();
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
      await openAdvanced();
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
      await openAdvanced();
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
      await openAdvanced();
      const line = await screen.findByText(/In use: arch-desk/);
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
      await openAdvanced();
      expect(await screen.findByText(/connection refused/)).toBeTruthy();
    });

    it.each([
      ["not-found", /Tailscale was not found/],
      ["not-connected", /not connected to a tailnet/],
      ["https-disabled", /HTTPS certificates are not enabled/],
    ] as const)("%s shows its reason", async (reason, text) => {
      remoteAccessGet.mockResolvedValue(withStatus({ reason }));
      renderWithProviders(<RemoteAccessSection />);
      await openAdvanced();
      expect(await screen.findByText(text)).toBeTruthy();
    });

    it("waiting says it starts with remote access while that is off", async () => {
      remoteAccessGet.mockResolvedValue({
        ...withStatus({ reason: "waiting" }),
        enabled: false,
      });
      renderWithProviders(<RemoteAccessSection />);
      await openAdvanced();
      expect(
        await screen.findByText(/Starts when remote access is on/),
      ).toBeTruthy();
    });

    it("not permitted shows the operator command as text to copy", async () => {
      remoteAccessGet.mockResolvedValue(
        withStatus({ reason: "not-permitted", message: "Access denied" }),
      );
      renderWithProviders(<RemoteAccessSection />);
      await openAdvanced();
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
      await openAdvanced();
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
      await openAdvanced();
      fireEvent.click(
        await screen.findByRole("button", { name: "Check again" }),
      );
      await waitFor(() => expect(remoteTailscaleCheck).toHaveBeenCalledOnce());
      expect(await screen.findByText(/In use: arch-desk/)).toBeTruthy();
    });

    it("the codes are asked for again once the certificate is in use", async () => {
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
      await openAdvanced();
      fireEvent.click(
        await screen.findByRole("button", { name: "Check again" }),
      );
      await waitFor(() => expect(remoteOpenCodes).toHaveBeenCalledTimes(2));
    });
  });

  it("offers to pair another Meguri only while remote access is on", async () => {
    remoteAccessGet.mockResolvedValue(OFF);
    const off = renderWithProviders(<RemoteAccessSection />);
    await screen.findByRole("switch", { name: "Remote access" });
    expect(screen.queryByText("Pair another Meguri")).toBeNull();
    off.unmount();
    remoteAccessGet.mockResolvedValue(ON);
    renderWithProviders(<RemoteAccessSection />);
    expect(await screen.findByText("Pair another Meguri")).toBeTruthy();
  });

  it("marks a paired PC as a PC and leaves a phone unmarked", async () => {
    remoteAccessGet.mockResolvedValue({
      ...ON,
      devices: [
        ...ON.devices,
        {
          id: "d2",
          name: "desk-pc",
          createdAt: 1_700_000_000,
          lastSeenAt: null,
          lastAddress: null,
          address: null,
          kind: "pc" as const,
        },
      ],
    });
    renderWithProviders(<RemoteAccessSection />);
    const pc = (await screen.findByText("desk-pc")).closest("div");
    const phone = screen.getByText("Pixel").closest("div");
    expect(pc?.textContent).toContain("PC");
    expect(phone?.textContent).not.toContain("PC");
  });
});

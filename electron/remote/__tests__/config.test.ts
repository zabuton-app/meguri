// Settings of the remote-access host, kept with the other settings in the
// library's app_settings.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writeStoredSettings } from "../../core/__tests__/storedSettings.js";

let userData = "";
vi.mock("electron", () => ({ app: { getPath: () => userData } }));

// appConfig keeps the library it opened for the session, so each test gets a
// fresh copy of the modules.
async function fresh() {
  vi.resetModules();
  const app = await import("../../core/appConfig.js");
  const remote = await import("../config.js");
  return { app, remote };
}

const device = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: `phone ${id}`,
  tokenHash: `hash-${id}`,
  createdAt: 1000,
  lastSeenAt: null,
  lastAddress: null,
  address: null,
  kind: "phone" as const,
  ...over,
});

beforeEach(() => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-remote-config-"));
});

afterEach(() => {
  fs.rmSync(userData, { recursive: true, force: true });
});

describe("the remote access settings", () => {
  it("defaults to off on port 47823 with nothing shared and no devices", async () => {
    const { app } = await fresh();
    expect(app.loadConfig().remoteAccess).toEqual({
      enabled: false,
      tailscaleCert: false,
      playbackControl: false,
      port: 47823,
      shareAll: false,
      sharedWorkspaceIds: [],
      devices: [],
    });
    expect(app.DEFAULT_REMOTE_PORT).toBe(47823);
  });

  it("an invalid stored value falls back field by field", async () => {
    writeStoredSettings(userData, {
      remoteAccess: {
        enabled: "yes",
        tailscaleCert: "yes",
        port: 80,
        shareAll: "yes",
        sharedWorkspaceIds: ["a", 7, null, "b"],
        devices: [device("ok"), { ...device("bad"), tokenHash: undefined }],
      },
    });
    const { app } = await fresh();
    expect(app.loadConfig().remoteAccess).toEqual({
      enabled: false,
      tailscaleCert: false,
      playbackControl: false,
      port: 47823,
      shareAll: false,
      sharedWorkspaceIds: ["a", "b"],
      devices: [device("ok")],
    });
  });

  it("a device keeps the address it paired through, if it is a plain host", async () => {
    writeStoredSettings(userData, {
      remoteAccess: {
        devices: [
          device("ts", { address: "arch-desk.taila770d4.ts.net" }),
          device("ip", { address: "192.168.1.5" }),
          device("old", { address: undefined }),
          device("odd", { address: 7 }),
          device("long", { address: "a".repeat(300) }),
        ],
      },
    });
    const { app } = await fresh();
    expect(app.loadConfig().remoteAccess.devices.map((d) => d.address)).toEqual(
      ["arch-desk.taila770d4.ts.net", "192.168.1.5", null, null, null],
    );
  });

  it("a device stored without a kind is a phone, and a PC stays one", async () => {
    writeStoredSettings(userData, {
      remoteAccess: {
        devices: [
          device("old", { kind: undefined }),
          device("odd", { kind: "tablet" }),
          device("pc", { kind: "pc" }),
        ],
      },
    });
    const { app } = await fresh();
    expect(app.loadConfig().remoteAccess.devices.map((d) => d.kind)).toEqual([
      "phone",
      "phone",
      "pc",
    ]);
  });

  it("setRemoteAccess keeps other owners' fields", async () => {
    const { app, remote } = await fresh();
    app.saveNoteTemplate("## Source");
    const result = remote.setRemoteAccess({ enabled: true });
    expect(result.enabled).toBe(true);
    expect(app.loadConfig().remoteAccess.enabled).toBe(true);
    expect(app.loadConfig().noteTemplate).toBe("## Source");
  });

  it("setRemoteAccess changes only the fields it is given", async () => {
    const { app, remote } = await fresh();
    remote.addDevice(device("a"));
    remote.setRemoteAccess({ port: 50000, sharedWorkspaceIds: ["w"] });
    expect(app.loadConfig().remoteAccess).toEqual({
      enabled: false,
      tailscaleCert: false,
      playbackControl: false,
      port: 50000,
      shareAll: false,
      sharedWorkspaceIds: ["w"],
      devices: [device("a")],
    });
  });

  it("tailscaleCert keeps a stored true and is set through setRemoteAccess", async () => {
    writeStoredSettings(userData, { remoteAccess: { tailscaleCert: true } });
    const { app, remote } = await fresh();
    expect(app.loadConfig().remoteAccess.tailscaleCert).toBe(true);
    expect(remote.setRemoteAccess({ tailscaleCert: false }).tailscaleCert).toBe(
      false,
    );
    expect(app.loadConfig().remoteAccess.tailscaleCert).toBe(false);
  });

  it("playbackControl is off unless a stored true says otherwise", async () => {
    writeStoredSettings(userData, { remoteAccess: { playbackControl: "yes" } });
    const { app, remote } = await fresh();
    expect(app.loadConfig().remoteAccess.playbackControl).toBe(false);
    expect(
      remote.setRemoteAccess({ playbackControl: true }).playbackControl,
    ).toBe(true);
    expect(app.loadConfig().remoteAccess.playbackControl).toBe(true);
  });

  it("touchDevice writes at most once a minute from the same address", async () => {
    const { app, remote } = await fresh();
    remote.addDevice(device("a"));
    const seen = () => app.loadConfig().remoteAccess.devices[0].lastSeenAt;
    remote.touchDevice("a", 5000, "192.168.1.20");
    expect(seen()).toBe(5000);
    remote.touchDevice("a", 5030, "192.168.1.20");
    expect(seen()).toBe(5000);
    remote.touchDevice("a", 5061, "192.168.1.20");
    expect(seen()).toBe(5061);
  });

  it("touchDevice records the address, and a new one at once", async () => {
    const { app, remote } = await fresh();
    remote.addDevice(device("a"));
    const stored = () => app.loadConfig().remoteAccess.devices[0];
    remote.touchDevice("a", 5000, "192.168.1.20");
    expect(stored()).toMatchObject({
      lastSeenAt: 5000,
      lastAddress: "192.168.1.20",
    });
    remote.touchDevice("a", 5010, "100.64.0.7");
    expect(stored()).toMatchObject({
      lastSeenAt: 5010,
      lastAddress: "100.64.0.7",
    });
  });

  it("a device stored before the address was recorded reads as not seen from one", async () => {
    writeStoredSettings(userData, {
      remoteAccess: { devices: [{ ...device("a"), lastAddress: undefined }] },
    });
    const { app } = await fresh();
    expect(app.loadConfig().remoteAccess.devices[0].lastAddress).toBeNull();
  });

  it("revokeDevice removes only that device and reports whether it existed", async () => {
    const { app, remote } = await fresh();
    remote.addDevice(device("a"));
    remote.addDevice(device("b"));
    expect(remote.revokeDevice("a")).toBe(true);
    expect(app.loadConfig().remoteAccess.devices.map((d) => d.id)).toEqual([
      "b",
    ]);
    expect(remote.revokeDevice("a")).toBe(false);
  });

  it("unshareWorkspace drops only that workspace", async () => {
    const { app, remote } = await fresh();
    remote.setRemoteAccess({ sharedWorkspaceIds: ["w1", "w2"] });
    remote.unshareWorkspace("w1");
    expect(app.loadConfig().remoteAccess.sharedWorkspaceIds).toEqual(["w2"]);
  });
});

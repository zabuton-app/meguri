import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerRecord } from "../../core/appConfig.js";
import { PeerError, type PeerClient, type PeerFailure } from "../client.js";
import { PeerMonitor } from "../monitor.js";

function record(over: Partial<PeerRecord> = {}): PeerRecord {
  return {
    id: "p1",
    name: "Desk",
    addresses: ["10.0.0.1"],
    port: 7777,
    fingerprint: "FP",
    lastGoodAddress: null,
    token: { scheme: "plain", value: "t" },
    workspaces: [
      { id: "gone", name: "Gone" },
      { id: "a1", name: "Old" },
    ],
    collections: [],
    lastConnectedAt: null,
    collapsed: false,
    ...over,
  };
}

vi.mock("../../core/logger.js", () => {
  const log = { error: vi.fn(), warn: vi.fn(), info: vi.fn() };
  return { scopedLog: () => log, default: log };
});

type Behavior = PeerFailure | "ok";

function setup(initial: Behavior = "ok", enabled = true) {
  let peers = [record()];
  const state = {
    behavior: initial,
    enabled,
    calls: 0,
    /** When set, a hello waits for it (taken when the hello starts). */
    gate: null as Promise<void> | null,
  };
  const clientFor = vi.fn(
    () =>
      ({
        hello: async () => {
          state.calls++;
          const behavior = state.behavior;
          if (state.gate) await state.gate;
          if (behavior !== "ok") throw new PeerError(behavior);
          return {
            protocol: 1,
            address: "10.0.0.9",
            addresses: ["10.0.0.9", "fe80::1%eth0"],
            port: 8888,
          };
        },
        call: async () => ({
          workspaces: [
            { id: "__all__", label: "All" },
            { id: "a1", label: "Movies", emoji: "x" },
          ],
          collections: [
            {
              id: "watch-later",
              name: "Watch Later",
              active: false,
              items: [{ workspaceId: "a1", fileId: 1, addedAt: 0 }],
              createdAt: 0,
              updatedAt: 0,
              locked: true,
            },
          ],
        }),
      }) as unknown as PeerClient,
  );
  const patch = vi.fn((id: string, p: Partial<PeerRecord>) => {
    peers = peers.map((r) => (r.id === id ? { ...r, ...p } : r));
  });
  const onChange = vi.fn();
  const monitor = new PeerMonitor({
    peers: () => peers,
    enabled: () => state.enabled,
    clientFor,
    patch,
    onChange,
    retryMs: 30_000,
    now: () => 5_000_000,
  });
  return {
    removeAll: () => {
      peers = [];
    },
    monitor,
    state,
    clientFor,
    patch,
    onChange,
    peers: () => peers,
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("PeerMonitor", () => {
  it("is checking before the first check", () => {
    expect(setup().monitor.status("p1")).toBe("checking");
  });

  it("stores what the host says when it answers", async () => {
    const t = setup();
    expect(await t.monitor.check("p1")).toBe("online");
    expect(t.monitor.status("p1")).toBe("online");
    expect(t.patch).toHaveBeenCalledWith("p1", {
      addresses: ["10.0.0.9"],
      port: 8888,
      lastGoodAddress: "10.0.0.9",
      lastConnectedAt: 5000,
      workspaces: [{ id: "a1", name: "Movies", emoji: "x" }],
      collections: [
        { id: "watch-later", name: "Watch Later", locked: true, count: 1 },
      ],
    });
    expect(t.onChange).toHaveBeenCalledTimes(1);
  });

  it.each(["unauthorized", "cert_changed", "host_old", "client_old"] as const)(
    "reports %s",
    async (f) => {
      const t = setup(f);
      expect(await t.monitor.check("p1")).toBe(f);
      expect(t.patch).not.toHaveBeenCalled();
    },
  );

  it("counts not_found, bad_response and timeout in a check as offline", async () => {
    const t = setup("not_found");
    expect(await t.monitor.check("p1")).toBe("offline");
    t.state.behavior = "bad_response";
    expect(await t.monitor.check("p1")).toBe("offline");
    t.state.behavior = "timeout";
    expect(await t.monitor.check("p1")).toBe("offline");
  });

  it("retries only an offline peer, not one the host refuses", async () => {
    const t = setup("unauthorized");
    t.monitor.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.monitor.status("p1")).toBe("unauthorized");
    const calls = t.state.calls;
    await vi.advanceTimersByTimeAsync(90_000);
    expect(t.state.calls).toBe(calls);
    t.monitor.stop();
  });

  it("a fresh check drops the result of the one already running", async () => {
    const t = setup("unauthorized");
    let openOld!: () => void;
    t.state.gate = new Promise<void>((r) => (openOld = r));
    const old = t.monitor.check("p1");
    // Re-paired meanwhile: the old check still holds the old token.
    t.state.behavior = "ok";
    t.state.gate = null;
    expect(await t.monitor.check("p1", true)).toBe("online");
    openOld();
    expect(await old).toBe("online");
    expect(t.monitor.status("p1")).toBe("online");
    expect(t.state.calls).toBe(2);
    expect(t.patch).toHaveBeenCalledTimes(1);
  });

  it("retries a peer that is not online and turns it online once", async () => {
    const t = setup("offline");
    t.monitor.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.monitor.status("p1")).toBe("offline");
    t.onChange.mockClear();
    t.state.behavior = "ok";
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.monitor.status("p1")).toBe("online");
    expect(t.onChange).toHaveBeenCalledTimes(1);
    const calls = t.state.calls;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.state.calls).toBe(calls);
    t.monitor.stop();
  });

  it("does not fire onChange when nothing changed", async () => {
    const t = setup("offline");
    await t.monitor.check("p1");
    t.onChange.mockClear();
    await t.monitor.check("p1");
    expect(t.onChange).not.toHaveBeenCalled();
  });

  it("does not overlap checks of one peer", async () => {
    const t = setup();
    const a = t.monitor.check("p1");
    const b = t.monitor.check("p1");
    await Promise.all([a, b]);
    expect(t.state.calls).toBe(1);
  });

  it("stop clears the timer", async () => {
    const t = setup("offline");
    t.monitor.start();
    await vi.advanceTimersByTimeAsync(0);
    t.monitor.stop();
    const calls = t.state.calls;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(t.state.calls).toBe(calls);
  });

  it("makes no client while the switch is off", async () => {
    const t = setup("ok", false);
    t.monitor.start();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await t.monitor.check("p1")).toBe("checking");
    expect(t.monitor.client("p1")).toBeNull();
    expect(t.clientFor).not.toHaveBeenCalled();
  });

  it("gives a client only when the token opens", () => {
    const t = setup();
    expect(t.monitor.client("p1")).not.toBeNull();
    t.clientFor.mockReturnValueOnce(null as never);
    expect(t.monitor.client("p1")).toBeNull();
  });

  it.each(["not_found", "bad_response", "timeout"] as const)(
    "a call that failed with %s leaves the peer's status alone",
    async (f) => {
      const t = setup();
      await t.monitor.check("p1");
      t.onChange.mockClear();
      t.monitor.report("p1", f);
      expect(t.monitor.status("p1")).toBe("online");
      expect(t.onChange).not.toHaveBeenCalled();
    },
  );

  it("checks again when something was not found, to learn what is shared", async () => {
    const t = setup();
    await t.monitor.check("p1");
    const calls = t.state.calls;
    t.monitor.report("p1", "not_found");
    expect(await t.monitor.check("p1")).toBe("online");
    expect(t.state.calls).toBe(calls + 1);
  });

  it("leaves a PC that is already offline to the timer", async () => {
    const t = setup("offline");
    await t.monitor.check("p1");
    const calls = t.state.calls;
    t.monitor.report("p1", "offline");
    t.monitor.report("p1", "not_found");
    expect(t.state.calls).toBe(calls);
  });

  it("takes a failure the router reports", async () => {
    const t = setup();
    await t.monitor.check("p1");
    t.onChange.mockClear();
    t.monitor.report("p1", "unauthorized");
    expect(t.monitor.status("p1")).toBe("unauthorized");
    expect(t.onChange).toHaveBeenCalledTimes(1);
  });

  it("checks before taking a reported offline: a blip leaves it online", async () => {
    const t = setup();
    await t.monitor.check("p1");
    const calls = t.state.calls;
    t.monitor.report("p1", "offline");
    expect(t.monitor.status("p1")).toBe("online");
    expect(await t.monitor.check("p1")).toBe("online");
    expect(t.state.calls).toBe(calls + 1);
  });

  it("a reported offline the check confirms takes the peer offline", async () => {
    const t = setup();
    await t.monitor.check("p1");
    t.state.behavior = "offline";
    t.monitor.report("p1", "offline");
    expect(await t.monitor.check("p1")).toBe("offline");
    expect(t.monitor.status("p1")).toBe("offline");
  });

  it("marks a peer with no usable token as unauthorized", async () => {
    const t = setup();
    t.clientFor.mockReturnValueOnce(null as never);
    expect(await t.monitor.check("p1")).toBe("unauthorized");
  });

  it("settles as offline when the record cannot be saved", async () => {
    const t = setup();
    t.patch.mockImplementationOnce(() => {
      throw new Error("disk");
    });
    expect(await t.monitor.check("p1")).toBe("offline");
    expect(t.monitor.status("p1")).toBe("offline");
  });

  it("settles as offline when the client throws something unexpected", async () => {
    const t = setup();
    t.clientFor.mockImplementationOnce(() => {
      throw new Error("boom");
    });
    expect(await t.monitor.check("p1")).toBe("offline");
  });

  it("drops the result of a peer removed during the check", async () => {
    const t = setup();
    const done = t.monitor.check("p1");
    t.removeAll();
    await done;
    expect(t.patch).not.toHaveBeenCalled();
    expect(t.onChange).not.toHaveBeenCalled();
    expect(t.monitor.status("p1")).toBe("checking");
  });
});

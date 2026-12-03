// Keeps track of whether each paired PC answers, and refreshes what it says
// about itself (addresses, workspaces) whenever it does.
import type { PeerRecord } from "../core/appConfig.js";
import type { PeerStatus } from "../../shared/ipc/schema.js";
import { scopedLog } from "../core/logger.js";
import { PeerError, type PeerClient, type PeerFailure } from "./client.js";
import type { patchPeer } from "./config.js";
import { readHost } from "./pairPeer.js";

export type { PeerStatus };

const log = scopedLog("peers");
const DEFAULT_RETRY_MS = 30_000;

/** The status a failed call leaves; a host that talks nonsense is as good as offline. */
function statusOf(failure: PeerFailure): PeerStatus {
  return failure === "not_found" || failure === "bad_response"
    ? "offline"
    : failure;
}

export interface PeerMonitorOptions {
  peers: () => PeerRecord[];
  enabled: () => boolean;
  /** Null when the stored token cannot be opened. */
  clientFor: (p: PeerRecord) => PeerClient | null;
  patch: typeof patchPeer;
  onChange: () => void;
  retryMs?: number;
  /** Unix ms, like Date.now. */
  now?: () => number;
}

export class PeerMonitor {
  private readonly statuses = new Map<string, PeerStatus>();
  private readonly running = new Map<string, Promise<PeerStatus>>();
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly o: PeerMonitorOptions) {}

  /** Checks every peer once, then each one that is not online every retryMs. */
  start(): void {
    this.stop();
    if (!this.o.enabled()) return;
    for (const p of this.o.peers()) void this.check(p.id);
    this.timer = setInterval(() => {
      if (!this.o.enabled()) return;
      for (const p of this.o.peers()) {
        if (this.status(p.id) !== "online") void this.check(p.id);
      }
    }, this.o.retryMs ?? DEFAULT_RETRY_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  status(peerId: string): PeerStatus {
    return this.statuses.get(peerId) ?? "checking";
  }

  /** Null unless the switch is on and the stored token opens. */
  client(peerId: string): PeerClient | null {
    if (!this.o.enabled()) return null;
    const peer = this.o.peers().find((p) => p.id === peerId);
    return peer ? this.o.clientFor(peer) : null;
  }

  /** A check that is already running is the answer to a second request. */
  check(peerId: string): Promise<PeerStatus> {
    if (!this.o.enabled()) return Promise.resolve(this.status(peerId));
    const running = this.running.get(peerId);
    if (running) return running;
    const next = this.run(peerId).finally(() => this.running.delete(peerId));
    this.running.set(peerId, next);
    return next;
  }

  /** The router reports a forwarded call that failed. */
  report(peerId: string, failure: PeerFailure): void {
    if (this.setStatus(peerId, statusOf(failure))) this.o.onChange();
  }

  private async run(peerId: string): Promise<PeerStatus> {
    const peer = this.o.peers().find((p) => p.id === peerId);
    if (!peer) return this.status(peerId);
    let result: { status: PeerStatus; patch?: Partial<PeerRecord> };
    try {
      const client = this.o.clientFor(peer);
      // A token that no longer opens is as good as one the host refuses.
      if (!client) {
        result = { status: "unauthorized" };
      } else {
        const host = await readHost(client);
        result = {
          status: "online",
          patch: {
            addresses:
              host.addresses.length > 0 ? host.addresses : peer.addresses,
            port: host.port ?? peer.port,
            lastGoodAddress: host.address,
            workspaces: host.workspaces,
          },
        };
      }
    } catch (e) {
      if (e instanceof PeerError) {
        result = { status: statusOf(e.failure) };
      } else {
        // Nobody awaits a background check; leave it settled, not rejected.
        log.error("peer check failed", e);
        result = { status: "offline" };
      }
    }
    // The peer was removed, or the switch turned off, while the host answered.
    if (!this.o.enabled() || !this.o.peers().some((p) => p.id === peerId)) {
      return this.status(peerId);
    }
    let storedChanged = false;
    if (result.patch) {
      const patch = result.patch;
      // lastConnectedAt moves on every success; it alone is not worth a redraw.
      storedChanged = (Object.keys(patch) as (keyof typeof patch)[]).some(
        (k) => JSON.stringify(patch[k]) !== JSON.stringify(peer[k]),
      );
      try {
        this.o.patch(peerId, {
          ...patch,
          lastConnectedAt: Math.floor((this.o.now ?? Date.now)() / 1000),
        });
      } catch (e) {
        log.error("peer record not saved", e);
        return this.settle(peerId, "offline", false);
      }
    }
    return this.settle(peerId, result.status, storedChanged);
  }

  private settle(
    peerId: string,
    status: PeerStatus,
    storedChanged: boolean,
  ): PeerStatus {
    if (this.setStatus(peerId, status) || storedChanged) this.o.onChange();
    return status;
  }

  private setStatus(peerId: string, status: PeerStatus): boolean {
    const changed = this.status(peerId) !== status;
    this.statuses.set(peerId, status);
    return changed;
  }
}

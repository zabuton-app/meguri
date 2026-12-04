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

/**
 * What a failure says about the peer as a whole: null when it is about the
 * one request (the host answered, or is still working on it). A subtitle the
 * host could not make, or a workspace it stopped sharing, must not take the
 * whole PC offline; the call fails with its own error instead.
 */
function peerStatusOf(failure: PeerFailure): PeerStatus | null {
  switch (failure) {
    case "not_found":
    case "bad_response":
    case "timeout":
      return null;
    default:
      return failure;
  }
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
  /** Per peer, the latest check started; an older one's result is dropped. */
  private readonly latest = new Map<string, number>();
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly o: PeerMonitorOptions) {}

  /** Checks every peer once, then each one offline (or never settled) every
   *  retryMs. One the host refuses, or of another version, waits for the user. */
  start(): void {
    this.stop();
    if (!this.o.enabled()) return;
    for (const p of this.o.peers()) void this.check(p.id);
    this.timer = setInterval(() => {
      if (!this.o.enabled()) return;
      for (const p of this.o.peers()) {
        const status = this.status(p.id);
        if (status === "offline" || status === "checking")
          void this.check(p.id);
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

  /**
   * A check that is already running is the answer to a second request,
   * unless `fresh`: the record changed since it started (a new pairing), so a
   * new one starts and the running one's result is dropped.
   */
  check(peerId: string, fresh = false): Promise<PeerStatus> {
    if (!this.o.enabled()) return Promise.resolve(this.status(peerId));
    const running = this.running.get(peerId);
    if (running && !fresh) return running;
    const generation = (this.latest.get(peerId) ?? 0) + 1;
    this.latest.set(peerId, generation);
    const next: Promise<PeerStatus> = this.run(peerId, generation).finally(
      () => {
        if (this.running.get(peerId) === next) this.running.delete(peerId);
      },
    );
    this.running.set(peerId, next);
    return next;
  }

  /**
   * The router and the download report a request that failed. One request
   * that reached no address may be a blip of the network, and offline swaps
   * what the user is looking at for the offline view: a check decides it.
   * Something not found may be a workspace the host stopped sharing; the
   * check brings back what it shares now.
   */
  report(peerId: string, failure: PeerFailure): void {
    const status = peerStatusOf(failure);
    if (status === "offline" || failure === "not_found") {
      // An offline PC is the timer's to check again, at its pace.
      if (this.status(peerId) !== "offline") void this.check(peerId);
    } else if (status && this.setStatus(peerId, status)) this.o.onChange();
  }

  private async run(peerId: string, generation: number): Promise<PeerStatus> {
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
            collections: host.collections,
          },
        };
      }
    } catch (e) {
      if (e instanceof PeerError) {
        // A host that cannot answer a check about itself is of no use now.
        result = { status: peerStatusOf(e.failure) ?? "offline" };
      } else {
        // Nobody awaits a background check; leave it settled, not rejected.
        log.error("peer check failed", e);
        result = { status: "offline" };
      }
    }
    // A newer check started meanwhile: its answer is the one that counts.
    if (this.latest.get(peerId) !== generation)
      return this.running.get(peerId) ?? this.status(peerId);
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

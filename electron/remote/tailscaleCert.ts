// Holds the certificate Tailscale issues for this machine's ts.net name, so
// the remote-access listeners can present it to phones that ask for the name.
// tailscaled renews it on its own; a refresh asks the CLI for the current one
// and re-reads it, without restarting the listeners.
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import tls from "node:tls";
import {
  fetchTailscaleCert,
  tailscaleName,
  type Exec,
  type TailscaleReason,
} from "./tailscale.js";

const CERT_FILE = "remote-ts-cert.pem";
const KEY_FILE = "remote-ts-key.pem";

export interface TailscaleCertStatus {
  reason: "off" | "waiting" | "in-use" | TailscaleReason;
  name: string | null;
  /** Milliseconds since the epoch. */
  expiresAt: number | null;
  message: string | null;
}

interface Loaded {
  name: string;
  context: tls.SecureContext;
  expiresAt: number;
}

/** SNI names compare case-insensitively and may end with the root's dot. */
function normalizeName(name: string): string {
  return name.replace(/\.$/, "").toLowerCase();
}

export class TailscaleCert {
  private readonly certFile: string;
  private readonly keyFile: string;
  private readonly now: () => number;
  private loaded: Loaded | null = null;
  private failure: { reason: TailscaleReason; message: string } | null = null;
  private running: Promise<void> | null = null;
  /** Counts the runs started, so drop sees one that began and ended meanwhile. */
  private started = 0;

  constructor(
    private readonly o: {
      dir: string;
      exec: Exec;
      findCli: () => Promise<string | null>;
      now?: () => number;
    },
  ) {
    this.certFile = path.join(o.dir, CERT_FILE);
    this.keyFile = path.join(o.dir, KEY_FILE);
    this.now = o.now ?? Date.now;
  }

  /** Never rejects: a failure is kept for status(). */
  refresh(): Promise<void> {
    // One run at a time: two `tailscale cert` calls would write the same files.
    if (!this.running) this.started++;
    this.running ??= this.doRefresh()
      .catch((e: unknown) =>
        this.fail({
          reason: "error",
          message: e instanceof Error ? e.message : String(e),
        }),
      )
      .finally(() => {
        this.running = null;
      });
    return this.running;
  }

  async drop(): Promise<void> {
    // A refresh still running, or one started while the files are being
    // deleted, would load the certificate and leave its files after the user
    // turned it off. Only an idle holder with no files counts as dropped,
    // including after a refresh that started and ended while deleting (slow
    // on Windows), which `running` alone would no longer show.
    let seen: number;
    do {
      while (this.running) await this.running;
      seen = this.started;
      this.loaded = null;
      this.failure = null;
      await Promise.all(
        [this.certFile, this.keyFile].map((f) => fs.rm(f, { force: true })),
      );
    } while (this.running || this.started !== seen);
  }

  contextFor(servername: string | undefined): tls.SecureContext | null {
    const usable = this.usable();
    if (!usable || !servername) return null;
    return normalizeName(servername) === usable.name
      ? this.loaded!.context
      : null;
  }

  usable(): { name: string } | null {
    const l = this.loaded;
    return l && this.now() < l.expiresAt ? { name: l.name } : null;
  }

  /** `tailscaleBound`: a listener on a Tailscale address is up. */
  status(
    remoteOn: boolean,
    wanted: boolean,
    tailscaleBound: boolean,
  ): TailscaleCertStatus {
    const none = { name: null, expiresAt: null };
    if (!wanted) return { reason: "off", ...none, message: null };
    if (!remoteOn) return { reason: "waiting", ...none, message: null };
    // Without a Tailscale address no phone can reach the name, so links keep
    // the IP; most often Tailscale went down after the last refresh.
    if (this.usable() && !tailscaleBound) {
      return {
        reason: "not-connected",
        ...none,
        message: null,
      };
    }
    if (this.usable()) {
      return {
        reason: "in-use",
        name: this.loaded!.name,
        expiresAt: this.loaded!.expiresAt,
        message: this.failure?.message ?? null,
      };
    }
    if (this.failure) return { ...this.failure, ...none };
    if (this.loaded) {
      return { reason: "error", ...none, message: "The certificate expired" };
    }
    // Nothing tried yet: the first refresh comes with the server.
    return { reason: "waiting", ...none, message: null };
  }

  private async doRefresh(): Promise<void> {
    const cli = await this.o.findCli();
    if (!cli) {
      return this.fail({ reason: "not-found", message: "Tailscale not found" });
    }
    const named = await tailscaleName(this.o.exec, cli);
    if (!named.ok) return this.fail(named);
    const fetched = await fetchTailscaleCert(
      this.o.exec,
      cli,
      named.name,
      this.certFile,
      this.keyFile,
    );
    if (!fetched.ok) return this.fail(fetched);
    const [cert, key] = await Promise.all([
      fs.readFile(this.certFile, "utf8"),
      fs.readFile(this.keyFile, "utf8"),
    ]);
    this.loaded = {
      name: named.name,
      context: tls.createSecureContext({ cert, key }),
      expiresAt: new crypto.X509Certificate(cert).validToDate.getTime(),
    };
    this.failure = null;
  }

  private fail(f: { reason: TailscaleReason; message: string }): void {
    this.failure = { reason: f.reason, message: f.message };
    // A certificate still valid keeps serving; the status shows the error.
    if (this.loaded && !this.usable()) this.loaded = null;
  }
}

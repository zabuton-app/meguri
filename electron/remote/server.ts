// The HTTPS listener paired phones reach. It binds only the private and
// Tailscale addresses the host has (never a wildcard), one server per address,
// so one address failing to bind leaves the others up. Settings are read on
// every request, so a revoke or unshare applies without a restart.
import crypto from "node:crypto";
import http from "node:http";
import https from "node:https";
import type net from "node:net";
import type tls from "node:tls";
import type { RemoteAccessConfig, RemoteDevice } from "../core/appConfig.js";
import { nowUnix } from "../core/db.js";
import { scopedLog } from "../core/logger.js";
import type { HostCert } from "./cert.js";
import { callRemote, type RemoteDeps } from "./channels.js";
import { touchDue } from "./config.js";
import type { PairingCodes } from "./pairing.js";
import { REMOTE_PROTOCOL } from "./protocol.js";
import {
  isAllowedAddress,
  listenAddresses,
  type ListenAddress,
} from "./ranges.js";
import { relayMedia } from "./relay.js";
import { peerTargetShared } from "./peerShare.js";
import { sharedIds } from "./shared.js";
import type { StaticFiles } from "./static.js";
import { phoneManifest } from "./manifest.js";
import type { LogoId } from "../../shared/ipc/schema.js";
import { REMOTE_PREFIX } from "../../shared/workspaceIds.js";
import type { TailscaleCert } from "./tailscaleCert.js";
import { findDevice, hashToken, newToken } from "./tokens.js";

const log = scopedLog("remote");

const MAX_BODY_BYTES = 1024 * 1024;
const COOKIE = "meguri_token";
const COOKIE_ATTRS =
  "HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=315360000";
const MAX_NAME_LENGTH = 64;
// tailscaled renews the certificate on its own; a daily look picks it up well
// before the old one expires.
const TAILSCALE_REFRESH_MS = 24 * 3600_000;
const CALL_ROUTE = /^\/api\/call\/([a-z_]+)$/;
// The ID is one segment, decoded in the branch: a host's is hex, another PC's
// is `remote:<peer>:<id>`, which a client may or may not percent-encode.
const MEDIA_ROUTE =
  /^\/ws\/([^/]+)\/(thumb|media|frame|waveform|download)\/(\d+)$/;
const HOST_ID = /^[0-9a-f]+$/;

// The phone page loads nothing from outside the host and cannot be framed.
const PAGE_CSP =
  "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

export interface RemoteServerOptions {
  /** The phone build. Without it every static route is 404. */
  staticFiles?: () => Promise<StaticFiles>;
  /**
   * Read the phone build for every request instead of once: in development
   * it is rebuilt while the app runs (#892).
   */
  reloadStaticFiles?: boolean;
  cert: () => Promise<HostCert>;
  config: () => RemoteAccessConfig;
  deps: RemoteDeps;
  mediaBase: () => string | null;
  mediaToken: () => string;
  pairing: PairingCodes;
  /** The codes another Meguri redeems; a device paired with one is a PC. */
  peerPairing: PairingCodes;
  addDevice: (d: RemoteDevice) => void;
  touchDevice: (id: string, now: number, address: string) => void;
  addresses?: () => ListenAddress[];
  /** The IP addresses a PC code carries, repeated to a paired PC by hello. */
  helloAddresses: () => string[];
  isAllowed?: (remote: string) => boolean;
  resyncMs?: number;
  /**
   * The logo picked on the desktop, for the web app manifest. Without it the
   * manifest is 404.
   */
  logoId?: () => LogoId;
  /**
   * Whether the host is listening: enabled with at least one address bound.
   * Called after an apply or a stop, only when it changed (the tray's badge).
   */
  onListeningChange?: (on: boolean) => void;
  /** Serves Tailscale's certificate on Tailscale listeners when opted in. */
  tailscaleCert?: TailscaleCert;
  now?: () => number;
}

interface Listener {
  tailscale: boolean;
  server: https.Server | null;
  error: string | null;
  sockets: Set<net.Socket>;
}

export class RemoteServer {
  private readonly addresses: () => ListenAddress[];
  private readonly isAllowed: (remote: string) => boolean;
  private readonly resyncMs: number;
  private readonly now: () => number;
  private readonly listeners = new Map<string, Listener>();
  private readonly deviceSockets = new Map<string, Set<net.Socket>>();
  private certPromise: Promise<HostCert> | null = null;
  private staticPromise: Promise<StaticFiles> | null = null;
  private listeningReported: boolean | null = null;
  private port: number | null = null;
  private certFingerprint: string | null = null;
  private timer: NodeJS.Timeout | null = null;
  // Null until the first refresh after a start; a start refreshes at once.
  private tsRefreshedAt: number | null = null;
  // Set once the copy is deleted, so the resync does not delete it again.
  private tsDropped = false;
  // apply() and stop() run one at a time; the resync timer and the settings
  // screen can both call them.
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly o: RemoteServerOptions) {
    this.addresses = o.addresses ?? listenAddresses;
    this.isAllowed = o.isAllowed ?? isAllowedAddress;
    this.resyncMs = o.resyncMs ?? 30_000;
    this.now = o.now ?? Date.now;
  }

  apply(): Promise<void> {
    return this.enqueue(async () => {
      try {
        await this.doApply();
      } finally {
        this.reportListening();
      }
    });
  }

  stop(): Promise<void> {
    return this.enqueue(async () => {
      await this.doStop();
      this.reportListening();
    });
  }

  private reportListening(): void {
    const on = [...this.listeners.values()].some((l) => l.server !== null);
    if (on === this.listeningReported) return;
    this.listeningReported = on;
    this.o.onListeningChange?.(on);
  }

  dropDevice(id: string): void {
    for (const socket of this.deviceSockets.get(id) ?? []) socket.destroy();
    this.deviceSockets.delete(id);
  }

  tailscaleCert(): TailscaleCert | null {
    return this.o.tailscaleCert ?? null;
  }

  /** Whether a listener on a Tailscale address is up, for the cert status. */
  tailscaleBound(): boolean {
    return [...this.listeners.values()].some(
      (l) => l.tailscale && l.server !== null,
    );
  }

  /** Null until a certificate has been loaded, i.e. until first enabled. */
  fingerprint(): string | null {
    return this.certFingerprint;
  }

  status(): { address: string; error: string | null }[] {
    return [...this.listeners].map(([address, l]) => ({
      address,
      error: l.error,
    }));
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const run = this.queue.then(task);
    this.queue = run.catch(() => {});
    return run;
  }

  private async doApply(): Promise<void> {
    const { enabled, port, tailscaleCert } = this.o.config();
    // Before the enabled check: switching it off while remote access is off
    // still deletes the copy.
    if (!tailscaleCert && this.o.tailscaleCert && !this.tsDropped) {
      await this.o.tailscaleCert.drop();
      this.tsDropped = true;
      this.tsRefreshedAt = null;
    }
    // While it is on, any refresh (this one or Settings' "Check again") can
    // load it, so the next off must drop again.
    if (tailscaleCert) this.tsDropped = false;
    if (!enabled) return this.doStop();
    // Once per lifetime: concurrent first calls would race on the cert files.
    this.certPromise ??= this.o.cert().catch((e: unknown) => {
      this.certPromise = null;
      throw e;
    });
    const cert = await this.certPromise;
    this.certFingerprint = cert.fingerprint;
    if (port !== this.port) {
      await Promise.all([...this.listeners.keys()].map((a) => this.unbind(a)));
      this.port = port;
    }
    const wanted = new Map(this.addresses().map((a) => [a.address, a]));
    const stale = [...this.listeners].filter(
      ([address, l]) => !wanted.has(address) || l.server === null,
    );
    await Promise.all(stale.map(([address]) => this.unbind(address)));
    await Promise.all(
      [...wanted.values()]
        .filter((a) => !this.listeners.has(a.address))
        .map((a) => this.bind(a, port, cert)),
    );
    // Not awaited: a hung CLI must not hold up turning remote access off,
    // which waits in the same queue. refresh() never rejects, and the
    // listeners ask the holder per handshake, so a late result still applies.
    // Until it is usable, every resync tries again: at login Meguri can start
    // before tailscaled is up. A run still in flight is shared, not repeated.
    if (tailscaleCert && this.o.tailscaleCert) {
      const now = this.now();
      if (
        this.tsRefreshedAt === null ||
        !this.o.tailscaleCert.usable() ||
        now - this.tsRefreshedAt >= TAILSCALE_REFRESH_MS
      ) {
        this.tsRefreshedAt = now;
        void this.o.tailscaleCert.refresh();
      }
    }
    if (!this.timer) {
      this.timer = setInterval(() => {
        this.apply().catch((e) => log.warn("resync failed:", e));
      }, this.resyncMs);
      this.timer.unref();
    }
  }

  private async doStop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.o.pairing.clear();
    this.o.peerPairing.clear();
    await Promise.all([...this.listeners.keys()].map((a) => this.unbind(a)));
    this.deviceSockets.clear();
    this.port = null;
    this.tsRefreshedAt = null;
  }

  private bind(
    { address, tailscale }: ListenAddress,
    port: number,
    cert: HostCert,
  ): Promise<void> {
    const tc = this.o.tailscaleCert;
    const server = https.createServer(
      {
        key: cert.key,
        cert: cert.cert,
        // The ts.net name resolves only to Tailscale addresses, so only their
        // listeners answer with it. Asked per handshake, so a refreshed or
        // dropped certificate applies without rebinding; no context falls
        // back to the self-signed one, which a phone paired by IP pinned.
        ...(tailscale && tc
          ? {
              SNICallback: (
                name: string,
                cb: (err: Error | null, ctx?: tls.SecureContext) => void,
              ) => cb(null, tc.contextFor(name) ?? undefined),
            }
          : {}),
      },
      (req, res) => {
        this.handle(req, res).catch((e: unknown) => {
          // The path only: a query can carry more than a log should keep.
          const pathname = (req.url ?? "/").split("?")[0];
          log.error(`${req.method} ${pathname} failed:`, e);
          if (!res.headersSent) send(res, 500);
          else res.destroy();
        });
      },
    );
    const listener: Listener = {
      tailscale,
      server,
      error: null,
      sockets: new Set(),
    };
    this.listeners.set(address, listener);
    server.on("connection", (socket: net.Socket) => {
      listener.sockets.add(socket);
      socket.on("close", () => listener.sockets.delete(socket));
    });
    return new Promise((resolve) => {
      // Kept after listening too: an unhandled server error would take the
      // whole app down.
      server.on("error", (e: NodeJS.ErrnoException) => {
        log.warn(`${address}:${port}:`, e.code);
        if (server.listening) return;
        listener.server = null;
        listener.error = e.code ?? "ERROR";
        resolve();
      });
      server.listen({ host: address, port }, () => resolve());
    });
  }

  private async unbind(address: string): Promise<void> {
    const listener = this.listeners.get(address);
    this.listeners.delete(address);
    if (!listener?.server) return;
    const closed = new Promise<void>((r) => listener.server!.close(() => r()));
    for (const socket of listener.sockets) socket.destroy();
    await closed;
  }

  private async handle(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    if (!this.isAllowed(req.socket.remoteAddress ?? "")) return send(res, 403);

    // The stop is queued, so a listener can outlive "off" for a moment.
    const config = this.o.config();
    if (!config.enabled) return send(res, 503);
    const { pathname, search } = new URL(req.url ?? "/", "https://host");
    const call = CALL_ROUTE.exec(pathname);
    const media = MEDIA_ROUTE.exec(pathname);

    if (req.method === "GET" && pathname === "/api/hello") {
      // Not a pairing attempt: a token that is not valid answers as none does.
      if (this.authenticate(req, config) === null)
        return sendJson(res, 200, { protocol: REMOTE_PROTOCOL });
      return sendJson(res, 200, {
        protocol: REMOTE_PROTOCOL,
        addresses: this.o.helloAddresses(),
        port: config.port,
      });
    }
    if (req.method === "POST" && pathname === "/api/pair")
      return this.pair(req, res);
    if (req.method === "POST" && call) {
      const device = this.authenticate(req, config);
      if (device === null) return send(res, 401);
      if (req.headers["x-meguri"] !== "1") return send(res, 403);
      const body = await readJson(req);
      if (typeof body === "number") return send(res, body);
      // Read again: a slow body can outlast an unshare or turning off.
      const fresh = this.o.config();
      if (!fresh.enabled) return send(res, 503);
      const result = await callRemote(
        this.o.deps,
        call[1],
        body.value,
        sharedIds(fresh, this.o.deps.ws.list()),
        device.kind,
        device.name,
      );
      return result.status === 200
        ? sendJson(res, 200, result.body)
        : send(res, result.status);
    }
    if (req.method === "GET" && media) {
      const device = this.authenticate(req, config);
      if (device === null) return send(res, 401);
      const [, rawId, kind, fileId] = media;
      let wsId: string;
      try {
        wsId = decodeURIComponent(rawId);
      } catch {
        return send(res, 404);
      }
      // Other PCs' media is the phone's alone, and only within its share set.
      if (wsId.startsWith(REMOTE_PREFIX)) {
        if (
          device.kind !== "phone" ||
          !peerTargetShared(this.o.deps.peers.shared(), wsId)
        )
          return send(res, 404);
      } else if (
        !HOST_ID.test(wsId) ||
        !sharedIds(config, this.o.deps.ws.list()).includes(wsId)
      )
        return send(res, 404);
      const base = this.o.mediaBase();
      if (!base) return send(res, 503);
      return relayMedia(
        req,
        res,
        `${base}/ws/${encodeURIComponent(wsId)}/${kind}/${fileId}${search}`,
        this.o.mediaToken(),
      );
    }
    // Like the page, no token: Chrome's install check fetches it without one.
    if (
      req.method === "GET" &&
      pathname === "/manifest.webmanifest" &&
      this.o.logoId
    ) {
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Content-Type", "application/manifest+json");
      return void res.end(JSON.stringify(phoneManifest(this.o.logoId())));
    }
    if (req.method === "GET" && this.o.staticFiles)
      return this.serveStatic(res, pathname);
    send(res, 404);
  }

  private async serveStatic(
    res: http.ServerResponse,
    pathname: string,
  ): Promise<void> {
    const files = this.o.reloadStaticFiles
      ? await this.o.staticFiles!()
      : await (this.staticPromise ??= this.o.staticFiles!().catch(
          (e: unknown) => {
            this.staticPromise = null;
            throw e;
          },
        ));
    const file = files.get(pathname);
    if (!file) return send(res, 404);
    const html = file.type.startsWith("text/html");
    res.setHeader(
      "Cache-Control",
      pathname.startsWith("/assets/")
        ? "max-age=31536000, immutable"
        : "no-cache",
    );
    if (html) res.setHeader("Content-Security-Policy", PAGE_CSP);
    res.writeHead(200, {
      "Content-Type": file.type,
      "Content-Length": file.body.length,
    });
    res.end(file.body);
  }

  private async pair(
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    const body = await readJson(req);
    if (typeof body === "number") return send(res, body);
    const { secret, name } = (body.value ?? {}) as Record<string, unknown>;
    const trimmed = typeof name === "string" ? name.trim() : "";
    // Checked before redeeming, so a malformed request does not use up the code.
    if (
      typeof secret !== "string" ||
      trimmed.length < 1 ||
      trimmed.length > MAX_NAME_LENGTH
    )
      return send(res, 400);
    // Which code matched decides the kind; the request never does.
    const kind = this.o.pairing.redeem(secret)
      ? "phone"
      : this.o.peerPairing.redeem(secret)
        ? "pc"
        : null;
    if (!kind) return send(res, 403);
    const token = newToken();
    this.o.addDevice({
      id: crypto.randomUUID(),
      name: trimmed,
      tokenHash: hashToken(token),
      createdAt: nowUnix(),
      lastSeenAt: null,
      lastAddress: null,
      address: pairedThrough(req),
      kind,
    });
    res.setHeader("Set-Cookie", `${COOKIE}=${token}; ${COOKIE_ATTRS}`);
    sendJson(res, 200, { ok: true });
  }

  /**
   * The stored device behind the request's token, or null. Records the socket
   * under the device, so revoking it can cut open streams.
   */
  private authenticate(
    req: http.IncomingMessage,
    config: RemoteAccessConfig,
  ): RemoteDevice | null {
    const token = tokenOf(req);
    const device = token ? findDevice(config.devices, token) : null;
    if (!device) return null;
    let sockets = this.deviceSockets.get(device.id);
    if (!sockets) {
      sockets = new Set();
      this.deviceSockets.set(device.id, sockets);
    }
    const socket = req.socket;
    if (!sockets.has(socket)) {
      sockets.add(socket);
      socket.once("close", () => sockets.delete(socket));
    }
    // The same check touchDevice applies, made here to skip its write.
    const now = nowUnix();
    const address = clientAddress(req);
    if (touchDue(device, now, address))
      this.o.touchDevice(device.id, now, address);
    return device;
  }
}

function tokenOf(req: http.IncomingMessage): string | null {
  const auth = req.headers.authorization;
  if (auth?.startsWith("Bearer ")) return auth.slice("Bearer ".length);
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === COOKIE) return rest.join("=");
  }
  return null;
}

/** The parsed body, or the status to answer with. Never echoes the input. */
async function readJson(
  req: http.IncomingMessage,
): Promise<{ value: unknown } | number> {
  const type = (req.headers["content-type"] ?? "").split(";")[0].trim();
  if (type.toLowerCase() !== "application/json") return 415;
  if (Number(req.headers["content-length"] ?? 0) > MAX_BODY_BYTES) return 413;
  const text = await new Promise<string | null>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const onData = (chunk: Buffer) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) return void chunks.push(chunk);
      // Stop reading; send() closes the connection after the 413.
      req.off("data", onData).pause();
      resolve(null);
    };
    req.on("data", onData);
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
  if (text === null) return 413;
  try {
    return { value: JSON.parse(text) };
  } catch {
    return 400;
  }
}

/**
 * Which address the phone used, for the settings' device list: the name it
 * asked for in the TLS handshake (the Tailscale name), else the IP address it
 * connected to. A phone keeps working only through that address.
 */
function pairedThrough(req: http.IncomingMessage): string | null {
  const name = (req.socket as tls.TLSSocket).servername;
  if (typeof name === "string" && name) return name.slice(0, 255);
  const local = req.socket.localAddress;
  return local ? local.replace(/^::ffff:/i, "").split("%")[0] : null;
}

/** The IP address the request came from, IPv4-mapped ones as plain IPv4. */
function clientAddress(req: http.IncomingMessage): string {
  return (req.socket.remoteAddress ?? "")
    .replace(/^::ffff:/i, "")
    .split("%")[0]
    .slice(0, 255);
}

function send(res: http.ServerResponse, status: number): void {
  // An unread request body would otherwise be left on a reused connection.
  if (!res.req.complete) res.setHeader("Connection", "close");
  res.writeHead(status).end();
}

function sendJson(
  res: http.ServerResponse,
  status: number,
  body: unknown,
): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

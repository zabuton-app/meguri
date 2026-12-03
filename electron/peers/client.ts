// The accessing side's client to another Meguri's host server. The host's
// certificate is self-signed and names no address, so it is trusted by the
// fingerprint stored at pairing, checked before a byte of a request is sent.
import type http from "node:http";
import https from "node:https";
import tls from "node:tls";
import { z } from "zod";
import type { PeerRecord } from "../core/appConfig.js";
import { REMOTE_PROTOCOL } from "../remote/protocol.js";
import type { TokenCipher } from "./tokenCipher.js";

const DEFAULT_TIMEOUT_MS = 8000;
const COOKIE = "meguri_token";
// Far above any answer a host sends; only guards against a runaway stream.
const MAX_BODY_BYTES = 16 * 1024 * 1024;

export type PeerFailure =
  | "offline"
  | "unauthorized"
  | "cert_changed"
  | "host_old"
  | "client_old"
  | "not_found"
  | "bad_response";

export class PeerError extends Error {
  constructor(readonly failure: PeerFailure) {
    super(failure);
    this.name = "PeerError";
  }
}

export interface PeerClientOptions {
  addresses: string[];
  port: number;
  /** `X509Certificate.fingerprint256` of the host's certificate. */
  fingerprint: string;
  token: string | null;
  /** The address that answered last; tried first. */
  lastGood: string | null;
  /** Per address, until the response headers arrive. */
  timeoutMs?: number;
}

const Hello = z.object({
  protocol: z.number(),
  addresses: z.array(z.string()).optional(),
  port: z.number().int().optional(),
});

/** One address could not be reached; the next one may be. */
class Unreachable extends Error {}

export class PeerClient {
  private lastGood: string | null;
  private readonly timeoutMs: number;

  constructor(private readonly o: PeerClientOptions) {
    this.lastGood = o.lastGood;
    this.timeoutMs = o.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async hello(): Promise<{
    protocol: number;
    addresses?: string[];
    port?: number;
    address: string;
  }> {
    const { res, address } = await this.send("GET", "/api/hello", this.auth());
    if (res.statusCode !== 200) {
      res.destroy();
      // 503: remote access is off there; 403: it refuses this address.
      throw new PeerError(
        res.statusCode === 503 || res.statusCode === 403
          ? "offline"
          : "bad_response",
      );
    }
    const parsed = Hello.safeParse(await this.readJson(res));
    if (!parsed.success) throw new PeerError("bad_response");
    const { protocol } = parsed.data;
    if (protocol < REMOTE_PROTOCOL) throw new PeerError("host_old");
    if (protocol > REMOTE_PROTOCOL) throw new PeerError("client_old");
    return { ...parsed.data, address };
  }

  async pair(
    secret: string,
    name: string,
  ): Promise<{ token: string; address: string }> {
    const { res, address } = await this.send(
      "POST",
      "/api/pair",
      { "Content-Type": "application/json" },
      JSON.stringify({ secret, name }),
      // The code may already be redeemed where the request went.
      false,
    );
    res.destroy();
    if (res.statusCode === 403) throw new PeerError("unauthorized");
    const token =
      res.statusCode === 200 ? cookieToken(res.headers["set-cookie"]) : null;
    if (!token) throw new PeerError("bad_response");
    return { token, address };
  }

  async call(
    channel: string,
    hostWorkspaceId: string | null,
    input: unknown,
  ): Promise<unknown> {
    if (!this.o.token) throw new PeerError("unauthorized");
    const body =
      hostWorkspaceId === null
        ? { input }
        : { workspaceId: hostWorkspaceId, input };
    const { res } = await this.send(
      "POST",
      `/api/call/${encodeURIComponent(channel)}`,
      {
        ...this.auth(),
        "x-meguri": "1",
        "Content-Type": "application/json",
      },
      JSON.stringify(body),
    );
    if (res.statusCode !== 200) {
      res.destroy();
      throw new PeerError(
        res.statusCode === 401
          ? "unauthorized"
          : res.statusCode === 404
            ? "not_found"
            : "bad_response",
      );
    }
    return this.readJson(res);
  }

  /** The host's response as it is; the caller reads or destroys it. */
  async media(
    path: string,
    headers: Record<string, string>,
  ): Promise<http.IncomingMessage> {
    const { res } = await this.send("GET", path, {
      ...headers,
      ...this.auth(),
    });
    return res;
  }

  private auth(): Record<string, string> {
    return this.o.token ? { Authorization: `Bearer ${this.o.token}` } : {};
  }

  /** The last good address first, then the others in order. */
  private order(): string[] {
    const { addresses } = this.o;
    const last = this.lastGood;
    return last ? [last, ...addresses.filter((a) => a !== last)] : addresses;
  }

  private async send(
    method: string,
    path: string,
    headers: Record<string, string>,
    body?: string,
    retryAfterWrite = true,
  ): Promise<{ res: http.IncomingMessage; address: string }> {
    for (const address of this.order()) {
      try {
        const res = await this.attempt(
          address,
          method,
          path,
          headers,
          body,
          retryAfterWrite,
        );
        this.lastGood = address;
        return { res, address };
      } catch (e) {
        if (!(e instanceof Unreachable)) throw e;
      }
    }
    throw new PeerError("offline");
  }

  private attempt(
    address: string,
    method: string,
    path: string,
    headers: Record<string, string>,
    body: string | undefined,
    retryAfterWrite: boolean,
  ): Promise<http.IncomingMessage> {
    const { port, fingerprint } = this.o;
    return new Promise((resolve, reject) => {
      // rejectUnauthorized: false is safe only because the fingerprint is
      // checked on secureConnect, before the socket is handed to the request:
      // the certificate is self-signed and names no address, so no chain or
      // name check could pass, and the pin is stricter than either.
      const socket = tls.connect({
        host: address,
        port,
        rejectUnauthorized: false,
      });
      let written = false;
      const fail = (e: Error) => {
        clearTimeout(timer);
        if (e instanceof Unreachable && written && !retryAfterWrite)
          e = new PeerError("offline");
        socket.destroy();
        reject(e);
      };
      const timer = setTimeout(() => fail(new Unreachable()), this.timeoutMs);
      socket.on("error", () => fail(new Unreachable()));
      socket.once("secureConnect", () => {
        if (socket.getPeerCertificate().fingerprint256 !== fingerprint)
          return fail(new PeerError("cert_changed"));
        // Node brackets an IPv6 host in the Host header.
        const req = https.request({
          host: address,
          port,
          method,
          path,
          headers,
          createConnection: () => socket,
        });
        req.on("error", () => fail(new Unreachable()));
        req.once("response", (res) => {
          clearTimeout(timer);
          resolve(res);
        });
        req.end(body);
        written = true;
      });
    });
  }

  private readJson(res: http.IncomingMessage): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const fail = (failure: PeerFailure) => {
        clearTimeout(timer);
        res.destroy();
        reject(new PeerError(failure));
      };
      const timer = setTimeout(() => fail("offline"), this.timeoutMs);
      if (Number(res.headers["content-length"] ?? 0) > MAX_BODY_BYTES)
        return fail("bad_response");
      const chunks: Buffer[] = [];
      let size = 0;
      res.on("data", (c: Buffer) => {
        size += c.length;
        if (size > MAX_BODY_BYTES) fail("bad_response");
        else chunks.push(c);
      });
      res.on("error", () => fail("offline"));
      res.on("close", () => {
        if (!res.complete) fail("offline");
      });
      res.on("end", () => {
        clearTimeout(timer);
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch {
          reject(new PeerError("bad_response"));
        }
      });
    });
  }
}

/**
 * One client per paired PC, so the address that answered last is tried first
 * on the next call too: a client made per call would start from the stored
 * address, which only a check moves, and wait out a dead one every time.
 * Rebuilt when what the client was made from (addresses, port, fingerprint,
 * sealed token) changes.
 */
export function peerClients(cipher: TokenCipher): {
  /** Null when the stored token cannot be opened. */
  clientFor: (p: PeerRecord) => PeerClient | null;
  /** Drops a removed peer's client. */
  forget: (peerId: string) => void;
} {
  const clients = new Map<string, { key: string; client: PeerClient }>();
  return {
    clientFor(p) {
      const key = JSON.stringify([p.addresses, p.port, p.fingerprint, p.token]);
      const cached = clients.get(p.id);
      if (cached?.key === key) return cached.client;
      const token = cipher.open(p.token);
      if (token === null) {
        clients.delete(p.id);
        return null;
      }
      const client = new PeerClient({
        addresses: p.addresses,
        port: p.port,
        fingerprint: p.fingerprint,
        token,
        lastGood: p.lastGoodAddress,
      });
      clients.set(p.id, { key, client });
      return client;
    },
    forget(peerId) {
      clients.delete(peerId);
    },
  };
}

function cookieToken(cookies: string[] | undefined): string | null {
  for (const cookie of cookies ?? []) {
    const [pair] = cookie.split(";");
    const eq = pair.indexOf("=");
    if (eq > 0 && pair.slice(0, eq).trim() === COOKIE)
      return pair.slice(eq + 1).trim() || null;
  }
  return null;
}

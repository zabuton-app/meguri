import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { PositionWriter } from "../../core/positionWriter.js";
import type { RemoteAccessConfig, RemoteDevice } from "../../core/appConfig.js";
import { loadOrCreateCert, type HostCert } from "../../remote/cert.js";
import type { RemoteDeps } from "../../remote/channels.js";
import { PairingCodes } from "../../remote/pairing.js";
import { REMOTE_PROTOCOL } from "../../remote/protocol.js";
import type { ListenAddress } from "../../remote/ranges.js";
import { RemoteServer, type RemoteServerOptions } from "../../remote/server.js";
import {
  PeerClient,
  PeerError,
  peerClients,
  type PeerFailure,
} from "../client.js";
import type { PeerRecord } from "../../core/appConfig.js";
import type { TokenCipher } from "../tokenCipher.js";
import { OTHER_LOOPBACKS } from "./loopback.js";

vi.mock("../../core/logger.js", () => {
  const log = { error: vi.fn(), warn: vi.fn(), info: vi.fn() };
  return { scopedLog: () => log, default: log };
});

const WS = "abc123";
const OTHER_FINGERPRINT = Array.from({ length: 32 }, () => "AB").join(":");

let hostCert: HostCert;
let certDir: string;

beforeAll(async () => {
  certDir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-peer-cert-"));
  hostCert = await loadOrCreateCert(certDir);
});

afterAll(() => {
  fs.rmSync(certDir, { recursive: true, force: true });
});

const LOCAL: ListenAddress = {
  address: "127.0.0.1",
  family: 4,
  tailscale: false,
  iface: "lo",
};

let cfg: RemoteAccessConfig;
let remote: RemoteServer | null = null;
let peerPairing: PairingCodes;
const cleanups: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  await remote?.stop();
  remote = null;
  for (const c of cleanups.splice(0)) await c();
});

async function freePort(): Promise<number> {
  const s = net.createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const { port } = s.address() as net.AddressInfo;
  await new Promise((r) => s.close(r));
  return port;
}

async function start(over: Partial<RemoteServerOptions> = {}) {
  cfg = {
    enabled: true,
    tailscaleCert: false,
    playbackControl: false,
    port: await freePort(),
    shareAll: false,
    sharedWorkspaceIds: [WS],
    devices: [],
  };
  peerPairing = new PairingCodes();
  const deps: RemoteDeps = {
    ws: {
      byId: () => null,
      list: () => [{ id: WS, path: "/videos", label: "Videos", active: true }],
    },
    queryClient: {
      run: vi.fn(async () => ({ items: [], nextCursor: null })) as never,
    },
    theme: () => null,
    css: () => null,
    home: () => ({
      show: true,
      startOnHome: false,
      resumePlayback: true,
      unreadable: [],
      layout: null,
      collections: [],
    }),
    logo: () => "data:image/png;base64,AAA",
    isScanning: () => false,
    collections: () => [],
    peers: { shared: () => [], forward: vi.fn() },
    edits: { setWatchLater: vi.fn(), played: vi.fn(), metaChanged: vi.fn() },
    positions: new PositionWriter(() => {}),
    hostName: () => "host",
    playback: { allowed: () => false, state: () => null, command: () => null },
  };
  const opts: RemoteServerOptions = {
    cert: async () => hostCert,
    config: () => cfg,
    deps,
    mediaBase: () => null,
    mediaToken: () => "media-token",
    pairing: new PairingCodes(),
    peerPairing,
    helloAddresses: () => ["192.0.2.7"],
    addDevice: (d: RemoteDevice) => {
      cfg = { ...cfg, devices: [...cfg.devices, d] };
    },
    touchDevice: () => {},
    addresses: () => [LOCAL],
    isAllowed: vi.fn(() => true),
    ...over,
  };
  remote = new RemoteServer(opts);
  await remote.apply();
  return opts;
}

function client(
  over: Partial<ConstructorParameters<typeof PeerClient>[0]> = {},
): PeerClient {
  return new PeerClient({
    addresses: ["127.0.0.1"],
    port: cfg.port,
    fingerprint: hostCert.fingerprint,
    token: null,
    lastGood: null,
    ...over,
  });
}

async function failure(p: Promise<unknown>): Promise<PeerFailure> {
  const e = await p.then(
    () => null,
    (err: unknown) => err,
  );
  expect(e).toBeInstanceOf(PeerError);
  return (e as PeerError).failure;
}

/** An HTTPS server with the host's certificate that answers with `handler`. */
async function fakeHost(
  handler: http.RequestListener,
  host = "127.0.0.1",
  port = 0,
): Promise<number> {
  const server = https.createServer(
    { key: hostCert.key, cert: hostCert.cert },
    handler,
  );
  await new Promise<void>((r) => server.listen(port, host, r));
  cleanups.push(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });
  return (server.address() as net.AddressInfo).port;
}

/** An HTTPS server with a certificate of its own, as another machine has. */
async function otherTlsServer(host: string, port: number): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-peer-other-"));
  const own = await loadOrCreateCert(dir);
  const server = https.createServer({ key: own.key, cert: own.cert }, (_q, r) =>
    r.end("{}"),
  );
  await new Promise<void>((r) => server.listen(port, host, r));
  cleanups.push(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  });
}

/** A TCP server that accepts and never answers; counts its connections. */
async function silentServer(host = "127.0.0.1", port = 0) {
  const sockets = new Set<net.Socket>();
  const server = net.createServer((s) => sockets.add(s));
  await new Promise<void>((r) => server.listen(port, host, r));
  cleanups.push(async () => {
    for (const s of sockets) s.destroy();
    await new Promise((r) => server.close(r));
  });
  return {
    port: (server.address() as net.AddressInfo).port,
    connections: () => sockets.size,
  };
}

async function pairedToken(): Promise<string> {
  const { token } = await client().pair(peerPairing.start().secret, "Desk");
  return token;
}

describe("PeerClient", () => {
  it("hello answers with the host's protocol and the address that answered", async () => {
    await start();
    expect(await client().hello()).toEqual({
      protocol: REMOTE_PROTOCOL,
      address: "127.0.0.1",
    });
  });

  it("hello with a valid token also gets the host's addresses and port", async () => {
    await start();
    const token = await pairedToken();
    expect(await client({ token }).hello()).toEqual({
      protocol: REMOTE_PROTOCOL,
      addresses: ["192.0.2.7"],
      port: cfg.port,
      address: "127.0.0.1",
    });
  });

  it("refuses a certificate with another fingerprint before sending a request", async () => {
    const opts = await start();
    expect(
      await failure(client({ fingerprint: OTHER_FINGERPRINT }).hello()),
    ).toBe("cert_changed");
    expect(opts.isAllowed).not.toHaveBeenCalled();
  });

  it.runIf(OTHER_LOOPBACKS)(
    "passes over an address with another certificate to the host's own",
    async () => {
      await start();
      await otherTlsServer("127.0.0.2", cfg.port);
      const hello = await client({
        addresses: ["127.0.0.2", "127.0.0.1"],
      }).hello();
      expect(hello.address).toBe("127.0.0.1");
    },
  );

  it.runIf(OTHER_LOOPBACKS)(
    "is a changed certificate when no address has the pinned one",
    async () => {
      await start();
      await otherTlsServer("127.0.0.2", cfg.port);
      expect(
        await failure(
          client({
            addresses: ["127.0.0.2", "127.0.0.3"],
          }).hello(),
        ),
      ).toBe("cert_changed");
    },
  );

  it.runIf(OTHER_LOOPBACKS)(
    "falls through a dead address to the live one and reports it",
    async () => {
      await start();
      const hello = await client({
        addresses: ["127.0.0.2", "127.0.0.1"],
      }).hello();
      expect(hello.address).toBe("127.0.0.1");
    },
  );

  it.runIf(OTHER_LOOPBACKS)("tries the last good address first", async () => {
    await start();
    const other = await silentServer("127.0.0.2", cfg.port);
    const hello = await client({
      addresses: ["127.0.0.2", "127.0.0.1"],
      lastGood: "127.0.0.1",
      timeoutMs: 200,
    }).hello();
    expect(hello.address).toBe("127.0.0.1");
    expect(other.connections()).toBe(0);
  });

  it("a server that accepts and never answers is offline after the timeout", async () => {
    const silent = await silentServer();
    const c = new PeerClient({
      addresses: ["127.0.0.1"],
      port: silent.port,
      fingerprint: hostCert.fingerprint,
      token: null,
      lastGood: null,
      timeoutMs: 200,
    });
    const started = Date.now();
    expect(await failure(c.hello())).toBe("offline");
    expect(Date.now() - started).toBeGreaterThanOrEqual(150);
  });

  it.runIf(OTHER_LOOPBACKS)("is offline when no address answers", async () => {
    await start();
    expect(
      await failure(client({ addresses: ["127.0.0.2", "127.0.0.3"] }).hello()),
    ).toBe("offline");
  });

  it.each([
    [REMOTE_PROTOCOL - 1, "host_old"],
    [REMOTE_PROTOCOL + 1, "client_old"],
  ] as const)("a host speaking protocol %i is %s", async (protocol, want) => {
    const port = await fakeHost((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ protocol }));
    });
    const c = new PeerClient({
      addresses: ["127.0.0.1"],
      port,
      fingerprint: hostCert.fingerprint,
      token: null,
      lastGood: null,
    });
    expect(await failure(c.hello())).toBe(want);
  });

  it("reaches an IPv6 address with a bracketed Host header", async () => {
    let host: string | undefined;
    const port = await fakeHost((req, res) => {
      host = req.headers.host;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ protocol: REMOTE_PROTOCOL }));
    }, "::1");
    const c = new PeerClient({
      addresses: ["::1"],
      port,
      fingerprint: hostCert.fingerprint,
      token: null,
      lastGood: null,
    });
    expect((await c.hello()).address).toBe("::1");
    expect(host).toBe(`[::1]:${port}`);
  });

  it("pairs with a live PC code, and the token authenticates calls", async () => {
    await start();
    const paired = await client().pair(peerPairing.start().secret, "Desk");
    expect(paired.address).toBe("127.0.0.1");
    expect(cfg.devices.map((d) => [d.name, d.kind])).toEqual([["Desk", "pc"]]);
    const out = await client({ token: paired.token }).call(
      "workspaces_list",
      null,
      undefined,
    );
    expect(out).toEqual({
      workspaces: [{ id: WS, label: "Videos" }],
      collections: [],
      // A paired PC never sees the host's own peers.
      peers: [],
    });
  });

  it.runIf(OTHER_LOOPBACKS)(
    "pair does not move on once the request went to an address",
    async () => {
      const opts = await start();
      // Completes the handshake with the host's certificate, then never answers.
      await fakeHost(() => {}, "127.0.0.2", cfg.port);
      const { secret } = peerPairing.start();
      expect(
        await failure(
          client({
            addresses: ["127.0.0.2", "127.0.0.1"],
            timeoutMs: 200,
          }).pair(secret, "Desk"),
        ),
      ).toBe("timeout");
      expect(opts.isAllowed).not.toHaveBeenCalled();
      expect(cfg.devices).toEqual([]);
    },
  );

  it.runIf(OTHER_LOOPBACKS)(
    "pair still moves past an address it could not connect to",
    async () => {
      await start();
      const { address } = await client({
        addresses: ["127.0.0.2", "127.0.0.1"],
      }).pair(peerPairing.start().secret, "Desk");
      expect(address).toBe("127.0.0.1");
    },
  );

  it("a wrong pairing secret is unauthorized", async () => {
    await start();
    peerPairing.start();
    expect(await failure(client().pair("wrong", "Desk"))).toBe("unauthorized");
  });

  it("a revoked token is unauthorized", async () => {
    await start();
    const token = await pairedToken();
    cfg = { ...cfg, devices: [] };
    expect(
      await failure(client({ token }).call("workspaces_list", null, undefined)),
    ).toBe("unauthorized");
  });

  it("an unknown channel or unshared workspace is not_found", async () => {
    await start();
    const token = await pairedToken();
    expect(await failure(client({ token }).call("nope", null, undefined))).toBe(
      "not_found",
    );
  });

  it.each([503, 403])("a hello answered with %i is offline", async (status) => {
    const port = await fakeHost((_req, res) => res.writeHead(status).end());
    const c = new PeerClient({
      addresses: ["127.0.0.1"],
      port,
      fingerprint: hostCert.fingerprint,
      token: null,
      lastGood: null,
    });
    expect(await failure(c.hello())).toBe("offline");
  });

  it("a body above the cap is bad_response", async () => {
    // Valid JSON (one long string), so only the cap can refuse it.
    const chunk = Buffer.alloc(1024 * 1024, 0x61);
    const port = await fakeHost((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.write('"');
      let sent = 0;
      const pump = () => {
        while (sent < 20 && !res.destroyed) {
          sent++;
          if (!res.write(chunk)) return void res.once("drain", pump);
        }
        res.end('"');
      };
      pump();
    });
    const c = new PeerClient({
      addresses: ["127.0.0.1"],
      port,
      fingerprint: hostCert.fingerprint,
      token: "t",
      lastGood: null,
    });
    expect(await failure(c.call("workspaces_list", null, undefined))).toBe(
      "bad_response",
    );
  });

  it("a declared length above the cap is bad_response before reading", async () => {
    const port = await fakeHost((_req, res) => {
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Content-Length": String(17 * 1024 * 1024),
      });
      res.write("{");
    });
    const c = new PeerClient({
      addresses: ["127.0.0.1"],
      port,
      fingerprint: hostCert.fingerprint,
      token: "t",
      lastGood: null,
    });
    expect(await failure(c.call("workspaces_list", null, undefined))).toBe(
      "bad_response",
    );
  });

  it("the channel name is encoded in the URL", async () => {
    let url: string | undefined;
    const port = await fakeHost((req, res) => {
      url = req.url;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end("{}");
    });
    const c = new PeerClient({
      addresses: ["127.0.0.1"],
      port,
      fingerprint: hostCert.fingerprint,
      token: "t",
      lastGood: null,
    });
    await c.call("a/../b?c", null, undefined);
    expect(url).toBe("/api/call/a%2F..%2Fb%3Fc");
  });

  it("other statuses and bad JSON are bad_response", async () => {
    let answer: (res: http.ServerResponse) => void = () => {};
    const port = await fakeHost((_req, res) => answer(res));
    const c = new PeerClient({
      addresses: ["127.0.0.1"],
      port,
      fingerprint: hostCert.fingerprint,
      token: "t",
      lastGood: null,
    });
    answer = (res) => res.writeHead(500).end();
    expect(await failure(c.call("workspaces_list", null, undefined))).toBe(
      "bad_response",
    );
    answer = (res) => res.writeHead(200).end("{not json");
    expect(await failure(c.call("workspaces_list", null, undefined))).toBe(
      "bad_response",
    );
  });

  it("calls carry the token, x-meguri and the host workspace ID", async () => {
    let seen: { headers: http.IncomingHttpHeaders; body: string } | null = null;
    const port = await fakeHost((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        seen = {
          headers: req.headers,
          body: Buffer.concat(chunks).toString(),
        };
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end("{}");
      });
    });
    const c = new PeerClient({
      addresses: ["127.0.0.1"],
      port,
      fingerprint: hostCert.fingerprint,
      token: "tok",
      lastGood: null,
    });
    await c.call("search_query", WS, { q: "x" });
    expect(seen!.headers.authorization).toBe("Bearer tok");
    expect(seen!.headers["x-meguri"]).toBe("1");
    expect(JSON.parse(seen!.body)).toEqual({
      workspaceId: WS,
      input: { q: "x" },
    });
  });

  it("media hands back the host's response with the caller's headers", async () => {
    let seen: http.IncomingHttpHeaders | null = null;
    let url: string | undefined;
    const port = await fakeHost((req, res) => {
      seen = req.headers;
      url = req.url;
      res.writeHead(206, { "Content-Type": "video/mp4" });
      res.end("0123");
    });
    const c = new PeerClient({
      addresses: ["127.0.0.1"],
      port,
      fingerprint: hostCert.fingerprint,
      token: "tok",
      lastGood: null,
    });
    const res = await c.media(`/ws/${WS}/media/1?x=1`, {
      Range: "bytes=0-3",
      Authorization: "Bearer forged",
    });
    const chunks: Buffer[] = [];
    for await (const chunk of res) chunks.push(chunk as Buffer);
    expect(res.statusCode).toBe(206);
    expect(Buffer.concat(chunks).toString()).toBe("0123");
    expect(url).toBe(`/ws/${WS}/media/1?x=1`);
    expect(seen!.range).toBe("bytes=0-3");
    expect(seen!.authorization).toBe("Bearer tok");
  });
});

describe("PeerClient waiting for a host it reached", () => {
  /** Two hosts with the host's certificate on one port; counts what each got. */
  async function twoHosts(slow: http.RequestListener) {
    const seen = { slow: 0, live: 0 };
    const port = await fakeHost((req, res) => {
      seen.slow++;
      slow(req, res);
    }, "127.0.0.2");
    await fakeHost(
      (_req, res) => {
        seen.live++;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end("{}");
      },
      "127.0.0.1",
      port,
    );
    return { port, seen };
  }

  it.runIf(OTHER_LOOPBACKS)(
    "a call the host is slow to answer times out without going to another address",
    async () => {
      const { port, seen } = await twoHosts(() => {});
      const c = new PeerClient({
        addresses: ["127.0.0.2", "127.0.0.1"],
        port,
        fingerprint: hostCert.fingerprint,
        token: "t",
        lastGood: null,
        timeoutMs: 100,
        responseTimeoutMs: 300,
      });
      const started = Date.now();
      expect(await failure(c.call("workspaces_list", null, undefined))).toBe(
        "timeout",
      );
      expect(Date.now() - started).toBeGreaterThanOrEqual(250);
      expect(seen).toEqual({ slow: 1, live: 0 });
    },
  );

  it.runIf(OTHER_LOOPBACKS)(
    "waits past the connect limit for a host that is working",
    async () => {
      const { port, seen } = await twoHosts((_req, res) => {
        setTimeout(() => {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end('{"done":true}');
        }, 300);
      });
      const c = new PeerClient({
        addresses: ["127.0.0.2", "127.0.0.1"],
        port,
        fingerprint: hostCert.fingerprint,
        token: "t",
        lastGood: null,
        timeoutMs: 100,
      });
      expect(await c.call("workspaces_list", null, undefined)).toEqual({
        done: true,
      });
      expect(seen).toEqual({ slow: 1, live: 0 });
    },
  );

  it.runIf(OTHER_LOOPBACKS)(
    "media times out waiting for the headers, on the address it reached",
    async () => {
      const { port, seen } = await twoHosts(() => {});
      const c = new PeerClient({
        addresses: ["127.0.0.2", "127.0.0.1"],
        port,
        fingerprint: hostCert.fingerprint,
        token: "t",
        lastGood: null,
        timeoutMs: 100,
        responseTimeoutMs: 300,
      });
      expect(await failure(c.media(`/ws/${WS}/waveform/1`, {}))).toBe(
        "timeout",
      );
      expect(seen).toEqual({ slow: 1, live: 0 });
    },
  );

  it.runIf(OTHER_LOOPBACKS)(
    "a connection the host drops after the check is offline, not resent",
    async () => {
      const { port, seen } = await twoHosts((req) => req.socket.destroy());
      const c = new PeerClient({
        addresses: ["127.0.0.2", "127.0.0.1"],
        port,
        fingerprint: hostCert.fingerprint,
        token: "t",
        lastGood: null,
      });
      expect(await failure(c.call("workspaces_list", null, undefined))).toBe(
        "offline",
      );
      expect(seen).toEqual({ slow: 1, live: 0 });
    },
  );
});

describe("PeerClient keeps the address that answered", () => {
  it.runIf(OTHER_LOOPBACKS)(
    "a call that fell through to another address goes there first next time",
    async () => {
      await start();
      const token = await pairedToken();
      const dead = await silentServer("127.0.0.2", cfg.port);
      const c = client({
        addresses: ["127.0.0.2", "127.0.0.1"],
        lastGood: "127.0.0.2",
        token,
        timeoutMs: 200,
      });
      await c.call("workspaces_list", null, undefined);
      expect(dead.connections()).toBe(1);
      await c.call("workspaces_list", null, undefined);
      await c.media(`/ws/${WS}/thumb/1`, {}).then((res) => res.destroy());
      expect(dead.connections()).toBe(1);
    },
  );
});

describe("peerClients", () => {
  const cipher: TokenCipher = {
    encrypted: () => true,
    seal: (t) => ({ scheme: "safe", value: t }),
    open: (t) => (t.value === "broken" ? null : t.value),
  };
  const record = (over: Partial<PeerRecord> = {}): PeerRecord => ({
    id: "p1",
    name: "Desk",
    addresses: ["10.0.0.1"],
    port: 7777,
    fingerprint: "FP",
    lastGoodAddress: null,
    token: { scheme: "safe", value: "t" },
    workspaces: [],
    collections: [],
    lastConnectedAt: null,
    collapsed: false,
    ...over,
  });

  it("hands out the same client until what it was made from changes", () => {
    const clients = peerClients(cipher);
    const first = clients.clientFor(record());
    expect(first).toBeInstanceOf(PeerClient);
    // A check moving the stored address or the workspaces keeps it.
    expect(
      clients.clientFor(
        record({ lastGoodAddress: "10.0.0.1", lastConnectedAt: 5 }),
      ),
    ).toBe(first);
    for (const over of [
      { addresses: ["10.0.0.2"] },
      { port: 7778 },
      { fingerprint: "FP2" },
      { token: { scheme: "safe" as const, value: "t2" } },
    ]) {
      expect(clients.clientFor(record(over))).not.toBe(first);
      expect(clients.clientFor(record())).not.toBe(first);
    }
  });

  it("forget drops a client, and a token that won't open gives none", () => {
    const clients = peerClients(cipher);
    const first = clients.clientFor(record());
    clients.forget("p1");
    expect(clients.clientFor(record())).not.toBe(first);
    expect(
      clients.clientFor(record({ token: { scheme: "safe", value: "broken" } })),
    ).toBeNull();
  });
});

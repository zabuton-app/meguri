import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import selfsigned from "selfsigned";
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
import type { LogoId } from "../../../shared/ipc/schema.js";
import type { Core } from "../../core/index.js";
import { nowUnix } from "../../core/db.js";
import { insertFile, newDb } from "../../core/__tests__/helpers.js";
import { startServer } from "../../core/server.js";
import { loadOrCreateCert, type HostCert } from "../cert.js";
import type { RemoteDeps } from "../channels.js";
import { PairingCodes } from "../pairing.js";
import { REMOTE_PROTOCOL } from "../protocol.js";
import type { ListenAddress } from "../ranges.js";
import { RemoteServer, type RemoteServerOptions } from "../server.js";
import { TOUCH_INTERVAL_SECONDS } from "../config.js";
import { ALL_ID } from "../../../shared/workspaceIds.js";
import type { StaticFiles } from "../static.js";
import { scopedLog } from "../../core/logger.js";
import type { TailscaleCert } from "../tailscaleCert.js";
import { hashToken } from "../tokens.js";

vi.mock("../../core/logger.js", () => {
  const log = { error: vi.fn(), warn: vi.fn(), info: vi.fn() };
  return { scopedLog: () => log, default: log };
});

const WS = "abc123";
const MEDIA_TOKEN = "media-token";
const TOKEN = "device-token";

let hostCert: HostCert;
let certDir: string;
let root: string;
let mediaServer: http.Server;
let mediaBase: string;
let fileId: number;

beforeAll(async () => {
  certDir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-remote-cert-"));
  hostCert = await loadOrCreateCert(certDir);

  root = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-remote-root-"));
  const file = path.join(root, "a.mp4");
  fs.writeFileSync(file, "0123456789");
  const { db, rootId } = newDb();
  fileId = insertFile(db, rootId, { relPath: "a.mp4", root, size: 10 });
  const core = { db, root, dataDir: root } as unknown as Core;
  ({ server: mediaServer } = await startServer(
    (id) => (id === WS ? core : null),
    MEDIA_TOKEN,
  ));
  const addr = mediaServer.address() as net.AddressInfo;
  mediaBase = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  await new Promise((r) => mediaServer.close(r));
  fs.rmSync(certDir, { recursive: true, force: true });
  fs.rmSync(root, { recursive: true, force: true });
});

const LOCAL: ListenAddress = {
  address: "127.0.0.1",
  family: 4,
  tailscale: false,
  iface: "lo",
};

let cfg: RemoteAccessConfig;
// What deps.ws.list() reports; a test pushes to it to register a workspace later.
let registered: { id: string; path: string; label: string; active: boolean }[];
let remote: RemoteServer | null = null;
let pairing: PairingCodes;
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

function device(): RemoteDevice {
  return {
    id: "dev1",
    name: "Phone",
    tokenHash: hashToken(TOKEN),
    createdAt: 1,
    lastSeenAt: null,
    lastAddress: null,
    address: null,
    kind: "phone",
  };
}

async function start(
  over: Partial<RemoteServerOptions> & {
    enabled?: boolean;
    useTailscaleCert?: boolean;
  } = {},
) {
  const { enabled = true, useTailscaleCert = false, ...rest } = over;
  cfg = {
    enabled,
    tailscaleCert: useTailscaleCert,
    playbackControl: false,
    port: await freePort(),
    shareAll: false,
    sharedWorkspaceIds: [WS],
    devices: [device()],
  };
  pairing = new PairingCodes();
  peerPairing = new PairingCodes();
  registered = [{ id: WS, path: root, label: "Videos", active: true }];
  const deps: RemoteDeps = {
    ws: {
      byId: (id) => (id === WS ? ({ root } as Core) : null),
      list: () => registered,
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
    cert: vi.fn(async () => hostCert),
    config: () => cfg,
    deps,
    mediaBase: () => mediaBase,
    mediaToken: () => MEDIA_TOKEN,
    pairing,
    peerPairing,
    helloAddresses: () => ["192.0.2.7"],
    addDevice: vi.fn((d: RemoteDevice) => {
      cfg = { ...cfg, devices: [...cfg.devices, d] };
    }),
    touchDevice: vi.fn(),
    addresses: () => [LOCAL],
    isAllowed: () => true,
    ...rest,
  };
  remote = new RemoteServer(opts);
  await remote.apply();
  return { opts, remote };
}

interface Reply {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function open(
  method: string,
  urlPath: string,
  headers: Record<string, string> = {},
  body?: string,
  host = "127.0.0.1",
): Promise<{ req: http.ClientRequest; res: http.IncomingMessage }> {
  return new Promise((resolve, reject) => {
    const req = https.request({
      host,
      port: cfg.port,
      path: urlPath,
      method,
      headers,
      agent: false,
      ca: hostCert.cert,
      // The certificate is not a CA; trust it as the whole chain.
      allowPartialTrustChain: true,
      // The certificate names no IP address; trust it by its fingerprint.
      checkServerIdentity: (_host, peer) =>
        peer.fingerprint256 === hostCert.fingerprint
          ? undefined
          : new Error("fingerprint mismatch"),
    });
    req.on("response", (res) => resolve({ req, res }));
    req.on("error", reject);
    req.end(body);
  });
}

async function request(
  method: string,
  urlPath: string,
  headers: Record<string, string> = {},
  body?: string,
  host?: string,
): Promise<Reply> {
  const { res } = await open(method, urlPath, headers, body, host);
  const chunks: Buffer[] = [];
  for await (const c of res) chunks.push(c as Buffer);
  return {
    status: res.statusCode ?? 0,
    headers: res.headers,
    body: Buffer.concat(chunks).toString(),
  };
}

const bearer = { Authorization: `Bearer ${TOKEN}` };
const callHeaders = {
  ...bearer,
  "X-Meguri": "1",
  "Content-Type": "application/json",
};
const listBody = JSON.stringify({ workspaceId: WS });

function iconOf(manifest: string): string {
  return (JSON.parse(manifest) as { icons: { src: string }[] }).icons[0].src;
}

/** An upstream media server that sends a little and then never finishes. */
async function slowUpstream(): Promise<string> {
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "video/mp4" });
    res.write("x");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  cleanups.push(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });
  return `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`;
}

function closed(res: http.IncomingMessage): Promise<void> {
  return new Promise((r) => res.socket.once("close", () => r()));
}

function refused(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.connect(port, "127.0.0.1");
    s.once("connect", () => {
      s.destroy();
      resolve(false);
    });
    s.once("error", () => resolve(true));
  });
}

describe("RemoteServer", () => {
  it("reports when it starts and stops listening, and only on a change", async () => {
    const onListeningChange = vi.fn();
    const { remote } = await start({ onListeningChange });
    expect(onListeningChange.mock.calls).toEqual([[true]]);
    await remote.apply();
    expect(onListeningChange.mock.calls).toEqual([[true]]);
    cfg = { ...cfg, enabled: false };
    await remote.apply();
    expect(onListeningChange.mock.calls).toEqual([[true], [false]]);
  });

  it("is not listening when no address could be bound", async () => {
    const onListeningChange = vi.fn();
    await start({ onListeningChange, addresses: () => [] });
    expect(onListeningChange.mock.calls).toEqual([[false]]);
  });

  it("nothing listens while disabled", async () => {
    const { opts, remote } = await start({ enabled: false });
    expect(remote.status()).toEqual([]);
    expect(opts.cert).not.toHaveBeenCalled();
    expect(await refused(cfg.port)).toBe(true);
  });

  it("hello answers the protocol without auth", async () => {
    await start();
    const r = await request("GET", "/api/hello");
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toEqual({ protocol: REMOTE_PROTOCOL });
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("hello with a valid token adds the addresses and the port", async () => {
    const { opts } = await start();
    const r = await request("GET", "/api/hello", bearer);
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toEqual({
      protocol: REMOTE_PROTOCOL,
      addresses: ["192.0.2.7"],
      port: cfg.port,
    });
    // Authenticated like any call (not a pairing attempt).
    expect(opts.touchDevice).toHaveBeenCalledWith(
      "dev1",
      expect.any(Number),
      "127.0.0.1",
    );
  });

  it("hello with an unknown or revoked token has no addresses", async () => {
    await start();
    const wrong = await request("GET", "/api/hello", {
      Authorization: "Bearer nope",
    });
    expect(JSON.parse(wrong.body)).toEqual({ protocol: REMOTE_PROTOCOL });
    cfg = { ...cfg, devices: [] };
    const revoked = await request("GET", "/api/hello", bearer);
    expect(revoked.status).toBe(200);
    expect(JSON.parse(revoked.body)).toEqual({ protocol: REMOTE_PROTOCOL });
  });

  it("a waveform request is relayed", async () => {
    const stub = http.createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "image/png" });
      res.end(`wave:${req.url}`);
    });
    await new Promise<void>((r) => stub.listen(0, "127.0.0.1", r));
    cleanups.push(() => new Promise<void>((r) => stub.close(() => r())));
    const base = `http://127.0.0.1:${(stub.address() as net.AddressInfo).port}`;
    await start({ mediaBase: () => base });
    const r = await request("GET", `/ws/${WS}/waveform/${fileId}`, bearer);
    expect(r.status).toBe(200);
    expect(r.body).toBe(`wave:/ws/${WS}/waveform/${fileId}`);
    expect((await request("GET", `/ws/${WS}/waveform/${fileId}`)).status).toBe(
      401,
    );
  });

  it("pairing sets a cookie that authenticates calls", async () => {
    const { opts } = await start();
    cfg.devices = [];
    const { secret } = pairing.start();
    const r = await request(
      "POST",
      "/api/pair",
      { "Content-Type": "application/json" },
      JSON.stringify({ secret, name: "  My phone  " }),
    );
    expect(r.status).toBe(200);
    expect(JSON.parse(r.body)).toEqual({ ok: true });
    const cookie = r.headers["set-cookie"]?.[0] ?? "";
    const m =
      /^meguri_token=([A-Za-z0-9_-]+); HttpOnly; Secure; SameSite=Strict; Path=\/; Max-Age=315360000$/.exec(
        cookie,
      );
    expect(m).not.toBeNull();
    const token = m![1];

    expect(cfg.devices).toHaveLength(1);
    const stored = cfg.devices[0];
    expect(stored.name).toBe("My phone");
    // Opened by IP: the address the phone connected to.
    expect(stored.address).toBe("127.0.0.1");
    expect(stored.tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(stored)).not.toContain(token);

    const call = await request(
      "POST",
      "/api/call/workspaces_list",
      {
        Cookie: `meguri_token=${token}`,
        "X-Meguri": "1",
        "Content-Type": "application/json",
      },
      listBody,
    );
    expect(call.status).toBe(200);
    expect(JSON.parse(call.body)).toEqual({
      workspaces: [{ id: WS, label: "Videos" }],
      collections: [],
      peers: [],
    });
    expect(opts.touchDevice).toHaveBeenCalledWith(
      stored.id,
      expect.any(Number),
      "127.0.0.1",
    );
    const [, at] = vi.mocked(opts.touchDevice).mock.calls[0];
    expect(Math.abs(at - nowUnix())).toBeLessThanOrEqual(2);
  });

  const redeem = (secret: string, name: string) =>
    request(
      "POST",
      "/api/pair",
      { "Content-Type": "application/json" },
      JSON.stringify({ secret, name }),
    );

  it("records the device kind by the code that was redeemed", async () => {
    await start();
    cfg.devices = [];
    expect((await redeem(peerPairing.start().secret, "Desk")).status).toBe(200);
    expect((await redeem(pairing.start().secret, "Phone")).status).toBe(200);
    expect(cfg.devices.map((d) => [d.name, d.kind])).toEqual([
      ["Desk", "pc"],
      ["Phone", "phone"],
    ]);
  });

  it("answers calls from a PC token and a phone token alike, and 401 for none", async () => {
    const { opts } = await start();
    const pc = {
      id: "3f2b8c1e-9a4d-4e6f-8b1a-2c3d4e5f6a7b",
      name: "study-pc",
      status: "online" as const,
      allId: null,
      workspaces: [],
      collections: [],
    };
    opts.deps.peers.shared = () => [pc];
    cfg.devices = [
      device(),
      { ...device(), id: "dev2", tokenHash: hashToken("pc-token"), kind: "pc" },
    ];
    const headers = (token: string) => ({
      Authorization: `Bearer ${token}`,
      "X-Meguri": "1",
      "Content-Type": "application/json",
    });
    // Only a phone sees the PCs this host is connected to.
    for (const [token, peers] of [
      [TOKEN, [pc]],
      ["pc-token", []],
    ] as const) {
      const r = await request(
        "POST",
        "/api/call/workspaces_list",
        headers(token),
        listBody,
      );
      expect(r.status).toBe(200);
      expect((JSON.parse(r.body) as { peers: unknown }).peers).toEqual(peers);
    }
    const unknown = await request(
      "POST",
      "/api/call/workspaces_list",
      headers("nope"),
      listBody,
    );
    expect(unknown.status).toBe(401);
  });

  it("a PC code and a phone code are live at once", async () => {
    await start();
    cfg.devices = [];
    const phone = pairing.start().secret;
    const pc = peerPairing.start().secret;
    expect((await redeem(pc, "Desk")).status).toBe(200);
    expect((await redeem(phone, "Phone")).status).toBe(200);
  });

  it("wrong secrets do not cancel the phone code or the PC code", async () => {
    await start();
    cfg.devices = [];
    const phone = pairing.start().secret;
    const pc = peerPairing.start().secret;
    for (let i = 0; i < 12; i++)
      expect((await redeem("wrong", "Other")).status).toBe(403);
    expect((await redeem(pc, "Desk")).status).toBe(200);
    expect((await redeem(phone, "Phone")).status).toBe(200);
  });

  it("pairing by name records the name the phone asked for", async () => {
    await start();
    cfg.devices = [];
    const { secret } = pairing.start();
    const status = await new Promise<number>((resolve, reject) => {
      const req = https.request({
        host: "127.0.0.1",
        port: cfg.port,
        path: "/api/pair",
        method: "POST",
        headers: { "Content-Type": "application/json" },
        servername: "arch-desk.taila770d4.ts.net",
        agent: false,
        ca: hostCert.cert,
        allowPartialTrustChain: true,
        checkServerIdentity: (_host, peer) =>
          peer.fingerprint256 === hostCert.fingerprint
            ? undefined
            : new Error("fingerprint mismatch"),
      });
      req.on("response", (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on("error", reject);
      req.end(JSON.stringify({ secret, name: "Phone" }));
    });
    expect(status).toBe(200);
    expect(cfg.devices[0].address).toBe("arch-desk.taila770d4.ts.net");
  });

  it("a wrong secret is 403 and the device list is unchanged", async () => {
    const { opts } = await start();
    pairing.start();
    const before = cfg.devices;
    const r = await request(
      "POST",
      "/api/pair",
      { "Content-Type": "application/json" },
      JSON.stringify({ secret: "wrong", name: "Phone" }),
    );
    expect(r.status).toBe(403);
    expect(r.headers["set-cookie"]).toBeUndefined();
    expect(cfg.devices).toBe(before);
    expect(opts.addDevice).not.toHaveBeenCalled();
  });

  it("calls need the token and the X-Meguri header", async () => {
    await start();
    const noToken = await request(
      "POST",
      "/api/call/workspaces_list",
      { "X-Meguri": "1", "Content-Type": "application/json" },
      listBody,
    );
    expect(noToken.status).toBe(401);
    const wrongToken = await request(
      "POST",
      "/api/call/workspaces_list",
      { ...callHeaders, Authorization: "Bearer nope" },
      listBody,
    );
    expect(wrongToken.status).toBe(401);
    const noHeader = await request(
      "POST",
      "/api/call/workspaces_list",
      { ...bearer, "Content-Type": "application/json" },
      listBody,
    );
    expect(noHeader.status).toBe(403);
    const ok = await request(
      "POST",
      "/api/call/workspaces_list",
      callHeaders,
      listBody,
    );
    expect(ok.status).toBe(200);
  });

  it("call bodies must be JSON and at most 1 MiB, and errors echo nothing", async () => {
    await start();
    const text = await request(
      "POST",
      "/api/call/workspaces_list",
      { ...callHeaders, "Content-Type": "text/plain" },
      listBody,
    );
    expect(text.status).toBe(415);
    // Only the headers go out: the host answers 413 without reading a body,
    // and a body still being written would race its close (a reset on Windows).
    const { req: bigReq, res: big } = await new Promise<{
      req: http.ClientRequest;
      res: http.IncomingMessage;
    }>((resolve, reject) => {
      const req = https.request({
        host: "127.0.0.1",
        port: cfg.port,
        path: "/api/call/workspaces_list",
        method: "POST",
        headers: { ...callHeaders, "Content-Length": String(1024 * 1024 + 1) },
        agent: false,
        ca: hostCert.cert,
        allowPartialTrustChain: true,
        checkServerIdentity: (_host, peer) =>
          peer.fingerprint256 === hostCert.fingerprint
            ? undefined
            : new Error("fingerprint mismatch"),
      });
      req.on("response", (res) => resolve({ req, res }));
      req.on("error", reject);
      req.flushHeaders();
    });
    expect(big.statusCode).toBe(413);
    bigReq.destroy();
    const bad = await request(
      "POST",
      "/api/call/workspaces_list",
      callHeaders,
      "{not json SECRET-INPUT",
    );
    expect(bad.status).toBe(400);
    expect(bad.body).not.toContain("SECRET-INPUT");
  });

  it("the phone page needs no token and carries the CSP", async () => {
    const staticFiles: StaticFiles = {
      get: (p) =>
        p === "/pair"
          ? { body: Buffer.from("<html>"), type: "text/html; charset=utf-8" }
          : p === "/assets/a.js"
            ? { body: Buffer.from("x"), type: "text/javascript" }
            : null,
    };
    await start({ staticFiles: async () => staticFiles });
    const page = await request("GET", "/pair");
    expect(page.status).toBe(200);
    expect(page.body).toBe("<html>");
    expect(page.headers["content-security-policy"]).toBe(
      "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    );
    expect(page.headers["x-content-type-options"]).toBe("nosniff");
    expect(page.headers["cache-control"]).toBe("no-cache");
    const asset = await request("GET", "/assets/a.js");
    expect(asset.headers["cache-control"]).toBe("max-age=31536000, immutable");
    expect(asset.headers["content-security-policy"]).toBeUndefined();
    expect((await request("GET", "/missing")).status).toBe(404);
    expect((await request("POST", "/pair")).status).toBe(404);
  });

  it("reads the phone build once, or for every request when asked to", async () => {
    // In development the page is rebuilt while the app runs (#892).
    const page = (body: string): StaticFiles => ({
      get: () => ({ body: Buffer.from(body), type: "text/html" }),
    });
    let built = "first";
    const staticFiles = vi.fn(async () => page(built));
    await start({ staticFiles });
    expect((await request("GET", "/pair")).body).toBe("first");
    built = "second";
    expect((await request("GET", "/pair")).body).toBe("first");
    expect(staticFiles).toHaveBeenCalledOnce();

    await remote?.stop();
    built = "first";
    await start({ staticFiles, reloadStaticFiles: true });
    expect((await request("GET", "/pair")).body).toBe("first");
    built = "second";
    expect((await request("GET", "/pair")).body).toBe("second");
  });

  it("logs why a request failed, without its query", async () => {
    const log = vi.mocked(scopedLog("remote"));
    log.error.mockClear();
    await start({
      staticFiles: () => Promise.reject(new Error("ENOENT out/phone")),
    });
    expect((await request("GET", "/pair?secret=1")).status).toBe(500);
    expect(log.error.mock.calls).toContainEqual([
      "GET /pair failed:",
      expect.objectContaining({ message: "ENOENT out/phone" }),
    ]);
  });

  it("static files are 404 when none are configured", async () => {
    await start();
    expect((await request("GET", "/pair")).status).toBe(404);
  });

  it("static files still need an allowed address", async () => {
    const staticFiles: StaticFiles = {
      get: () => ({ body: Buffer.from("x"), type: "text/html" }),
    };
    await start({
      staticFiles: async () => staticFiles,
      isAllowed: () => false,
    });
    expect((await request("GET", "/pair")).status).toBe(403);
  });

  it("the manifest needs no token and follows the picked logo", async () => {
    let logo: LogoId = "dark";
    await start({ logoId: () => logo });
    const r = await request("GET", "/manifest.webmanifest");
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toBe("application/manifest+json");
    expect(r.headers["cache-control"]).toBe("no-cache");
    expect(iconOf(r.body)).toBe("/icons/dark-512.png");
    logo = "light";
    const again = await request("GET", "/manifest.webmanifest?v=1");
    expect(again.status).toBe(200);
    expect(iconOf(again.body)).toBe("/icons/light-512.png");
    expect((await request("POST", "/manifest.webmanifest")).status).toBe(404);
  });

  it("the manifest is 404 without logoId", async () => {
    await start();
    expect((await request("GET", "/manifest.webmanifest")).status).toBe(404);
  });

  it("the manifest is refused while off or to a refused address", async () => {
    await start({ logoId: () => "dark", isAllowed: () => false });
    expect((await request("GET", "/manifest.webmanifest")).status).toBe(403);
    await remote?.stop();
    await start({ logoId: () => "dark" });
    cfg = { ...cfg, enabled: false };
    expect((await request("GET", "/manifest.webmanifest")).status).toBe(503);
  });

  it("media is relayed with Range", async () => {
    await start();
    const r = await request("GET", `/ws/${WS}/media/${fileId}`, {
      ...bearer,
      Range: "bytes=2-5",
    });
    expect(r.status).toBe(206);
    expect(r.headers["content-range"]).toBe("bytes 2-5/10");
    expect(r.body).toBe("2345");
    expect(r.headers["cache-control"]).not.toBe("no-store");
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.headers["content-security-policy"]).toBe(
      "sandbox; default-src 'none'",
    );
    expect(r.headers["access-control-allow-origin"]).toBeUndefined();

    const noToken = await request("GET", `/ws/${WS}/media/${fileId}`);
    expect(noToken.status).toBe(401);
  });

  it("download is relayed as an attachment", async () => {
    await start();
    const r = await request("GET", `/ws/${WS}/download/${fileId}`, bearer);
    expect(r.status).toBe(200);
    expect(r.body).toBe("0123456789");
    expect(String(r.headers["content-disposition"])).toMatch(
      /^attachment; filename="a\.mp4"/,
    );
    expect((await request("GET", `/ws/${WS}/download/${fileId}`)).status).toBe(
      401,
    );
    cfg.sharedWorkspaceIds = [];
    expect(
      (await request("GET", `/ws/${WS}/download/${fileId}`, bearer)).status,
    ).toBe(404);
  });

  describe("media of other PCs", () => {
    const PEER = "3f2b8c1e-9a4d-4e6f-8b1a-2c3d4e5f6a7b";
    const REMOTE = `remote:${PEER}:${WS}`;
    const peerView = {
      id: PEER,
      name: "study-pc",
      status: "online" as const,
      allId: null,
      workspaces: [{ id: REMOTE, name: "Videos", rootPath: "/v" }],
      collections: [],
    };
    const PC_TOKEN = "pc-token";
    const pcBearer = { Authorization: `Bearer ${PC_TOKEN}` };

    /** A local media server that echoes the path it was asked for. */
    async function echoBase(): Promise<string> {
      const server = http.createServer((req, res) => {
        res.end(`got:${req.url}`);
      });
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
      cleanups.push(() => new Promise((r) => server.close(() => r())));
      return `http://127.0.0.1:${(server.address() as net.AddressInfo).port}`;
    }

    async function setUp(shared: unknown[]) {
      const base = await echoBase();
      const { opts } = await start({ mediaBase: () => base });
      opts.deps.peers.shared = () => shared as never;
      cfg.devices = [
        device(),
        {
          ...device(),
          id: "dev2",
          tokenHash: hashToken(PC_TOKEN),
          kind: "pc",
        },
      ];
    }

    const encoded = encodeURIComponent(REMOTE);

    it("is relayed to the encoded local URL, however the phone wrote the ID", async () => {
      await setUp([peerView]);
      for (const id of [REMOTE, encoded]) {
        const r = await request("GET", `/ws/${id}/thumb/${fileId}?v=1`, bearer);
        expect(r.status).toBe(200);
        expect(r.body).toBe(`got:/ws/${encoded}/thumb/${fileId}?v=1`);
      }
    });

    it("is 404 when the workspace is not in the share set", async () => {
      await setUp([]);
      expect(
        (await request("GET", `/ws/${encoded}/thumb/${fileId}`, bearer)).status,
      ).toBe(404);
    });

    it("is 404 for a paired PC even when the phone would see it", async () => {
      await setUp([peerView]);
      expect(
        (await request("GET", `/ws/${encoded}/thumb/${fileId}`, pcBearer))
          .status,
      ).toBe(404);
    });

    it("is 404 for a traversal-looking or undecodable ID", async () => {
      await setUp([peerView]);
      for (const id of ["..", "%2e%2e", "%2F", `${encoded}%2F..`, "%E0%A4%A"])
        expect(
          (await request("GET", `/ws/${id}/thumb/${fileId}`, bearer)).status,
        ).toBe(404);
    });
  });

  it("media of a workspace that is not shared is 404", async () => {
    await start();
    cfg.sharedWorkspaceIds = [];
    const r = await request("GET", `/ws/${WS}/media/${fileId}`, bearer);
    expect(r.status).toBe(404);
  });

  const searchWs = () =>
    request(
      "POST",
      "/api/call/files_search",
      callHeaders,
      JSON.stringify({ workspaceId: WS, input: { query: {} } }),
    );
  const mediaWs = () => request("GET", `/ws/${WS}/media/${fileId}`, bearer);

  it("a workspace added after share all is shared", async () => {
    await start();
    registered.length = 0;
    registered.push({ id: "other", path: root, label: "Other", active: true });
    cfg.shareAll = true;
    cfg.sharedWorkspaceIds = [];
    expect((await searchWs()).status).toBe(404);
    expect((await mediaWs()).status).toBe(404);
    registered.push({ id: WS, path: root, label: "Videos", active: false });
    expect((await searchWs()).status).toBe(200);
    expect((await mediaWs()).status).toBe(200);
  });

  it("share all off refuses an unchecked workspace", async () => {
    await start();
    cfg.sharedWorkspaceIds = [];
    cfg.shareAll = true;
    expect((await searchWs()).status).toBe(200);
    expect((await mediaWs()).status).toBe(200);
    cfg.shareAll = false;
    expect((await searchWs()).status).toBe(404);
    expect((await mediaWs()).status).toBe(404);
  });

  it("media under the All view's ID is 404 even with share all on", async () => {
    await start();
    cfg.shareAll = true;
    registered.push({ id: ALL_ID, path: "", label: "All", active: false });
    const r = await request("GET", `/ws/${ALL_ID}/media/${fileId}`, bearer);
    expect(r.status).toBe(404);
  });

  it("revoking a device destroys its open streams", async () => {
    const base = await slowUpstream();
    const { remote } = await start({ mediaBase: () => base });
    const { res } = await open("GET", `/ws/${WS}/media/${fileId}`, bearer);
    expect(res.statusCode).toBe(200);
    const gone = closed(res);
    remote.dropDevice("dev1");
    await gone;
  });

  it("turning off closes listeners and open streams", async () => {
    const base = await slowUpstream();
    const { remote } = await start({ mediaBase: () => base });
    const { secret } = pairing.start();
    const { res } = await open("GET", `/ws/${WS}/media/${fileId}`, bearer);
    const gone = closed(res);
    cfg.enabled = false;
    await remote.apply();
    await gone;
    expect(remote.status()).toEqual([]);
    expect(await refused(cfg.port)).toBe(true);
    expect(pairing.redeem(secret)).toBe(false);
  });

  it("a bind failure on one address leaves the others listening", async (ctx) => {
    const blocker = net.createServer();
    const bound = await new Promise<boolean>((resolve) => {
      blocker.once("error", () => resolve(false));
      blocker.listen(0, "127.0.0.2", () => resolve(true));
    });
    if (!bound) ctx.skip();
    cleanups.push(() => new Promise((r) => blocker.close(() => r())));
    const port = (blocker.address() as net.AddressInfo).port;

    const second: ListenAddress = { ...LOCAL, address: "127.0.0.2" };
    const { remote } = await start({ addresses: () => [LOCAL, second] });
    // start() picked its own port; move to the blocked one.
    cfg.port = port;
    await remote.apply();
    expect(remote.status()).toEqual([
      { address: "127.0.0.1", error: null },
      { address: "127.0.0.2", error: "EADDRINUSE" },
    ]);
    const r = await request("GET", "/api/hello");
    expect(r.status).toBe(200);
  });

  it("a client outside the allowed ranges gets 403", async () => {
    await start({ isAllowed: () => false });
    const r = await request("GET", "/api/hello");
    expect(r.status).toBe(403);
  });

  it("an address that appears later is bound on the next resync", async () => {
    let list: ListenAddress[] = [];
    const { remote } = await start({ addresses: () => list, resyncMs: 50 });
    expect(remote.status()).toEqual([]);
    list = [LOCAL];
    await vi.waitFor(() =>
      expect(remote.status()).toEqual([{ address: "127.0.0.1", error: null }]),
    );
    const r = await request("GET", "/api/hello");
    expect(r.status).toBe(200);
  });

  it("touchDevice is skipped for a device seen moments ago from the same address", async () => {
    const { opts } = await start();
    cfg = {
      ...cfg,
      devices: [
        {
          ...cfg.devices[0],
          lastSeenAt: nowUnix() - 10,
          lastAddress: "127.0.0.1",
        },
      ],
    };
    const r = await request(
      "POST",
      "/api/call/workspaces_list",
      callHeaders,
      "{}",
    );
    expect(r.status).toBe(200);
    expect(opts.touchDevice).not.toHaveBeenCalled();
    cfg = {
      ...cfg,
      devices: [
        {
          ...cfg.devices[0],
          lastSeenAt: nowUnix() - TOUCH_INTERVAL_SECONDS,
        },
      ],
    };
    await request("POST", "/api/call/workspaces_list", callHeaders, "{}");
    expect(opts.touchDevice).toHaveBeenCalledTimes(1);
  });

  it("touchDevice is called at once when the device connects from a new address", async () => {
    const { opts } = await start();
    cfg = {
      ...cfg,
      devices: [
        {
          ...cfg.devices[0],
          lastSeenAt: nowUnix() - 10,
          lastAddress: "192.168.1.20",
        },
      ],
    };
    await request("POST", "/api/call/workspaces_list", callHeaders, "{}");
    expect(opts.touchDevice).toHaveBeenCalledWith(
      "dev1",
      expect.any(Number),
      "127.0.0.1",
    );
  });

  it("answers 503 and nothing else while off, even if still listening", async () => {
    const { opts } = await start();
    cfg = { ...cfg, enabled: false };
    for (const [method, url] of [
      ["GET", "/api/hello"],
      ["POST", "/api/call/workspaces_list"],
    ] as const) {
      const r = await request(
        method,
        url,
        callHeaders,
        method === "POST" ? "{}" : undefined,
      );
      expect(r.status).toBe(503);
    }
    expect(opts.touchDevice).not.toHaveBeenCalled();
  });

  it("a call unshared while its body is still arriving is 404", async () => {
    await start();
    const payload = JSON.stringify({
      workspaceId: WS,
      input: { query: {} },
    });
    const status = await new Promise<number>((resolve, reject) => {
      const req = https.request(
        {
          host: "127.0.0.1",
          port: cfg.port,
          path: "/api/call/files_search",
          method: "POST",
          headers: callHeaders,
          agent: false,
          ca: hostCert.cert,
          allowPartialTrustChain: true,
          checkServerIdentity: () => undefined,
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on("error", reject);
      req.write(payload.slice(0, 5));
      setTimeout(() => {
        cfg = { ...cfg, sharedWorkspaceIds: [] };
        req.end(payload.slice(5));
      }, 100);
    });
    expect(status).toBe(404);
  });

  it("anything else is 404", async () => {
    await start();
    expect((await request("GET", "/", bearer)).status).toBe(404);
    expect((await request("GET", "/api/call/workspaces_list")).status).toBe(
      404,
    );
  });
});

describe("RemoteServer with the Tailscale certificate", () => {
  const NAME = "arch-desk.taila770d4.ts.net";
  const TS: ListenAddress = { ...LOCAL, tailscale: true };
  let tsPems: { key: string; cert: string; fingerprint: string };

  beforeAll(async () => {
    const g = await selfsigned.generate([{ name: "commonName", value: NAME }], {
      keySize: 2048,
      algorithm: "sha256",
    });
    tsPems = {
      key: g.private,
      cert: g.cert,
      fingerprint: new (await import("node:crypto")).X509Certificate(g.cert)
        .fingerprint256,
    };
  });

  /** Stands in for the holder: serves the test pair for NAME while loaded. */
  function stub() {
    let ctx: tls.SecureContext | null = null;
    const tc = {
      refresh: vi.fn(async () => {
        ctx = tls.createSecureContext({ key: tsPems.key, cert: tsPems.cert });
      }),
      drop: vi.fn(async () => {
        ctx = null;
      }),
      contextFor: vi.fn((name: string | undefined) =>
        name === NAME ? ctx : null,
      ),
      usable: vi.fn(() => (ctx ? { name: NAME } : null)),
    };
    return Object.assign(tc as unknown as TailscaleCert, { mock: tc });
  }

  function peer(servername?: string): Promise<string> {
    return new Promise((resolve, reject) => {
      const s = tls.connect(
        {
          host: "127.0.0.1",
          port: cfg.port,
          servername,
          rejectUnauthorized: false,
        },
        () => {
          const fp = s.getPeerCertificate().fingerprint256;
          s.end();
          resolve(fp);
        },
      );
      s.on("error", reject);
    });
  }

  it("a Tailscale listener serves it to the name and the self-signed one otherwise", async () => {
    const tc = stub();
    const { remote } = await start({
      addresses: () => [TS],
      tailscaleCert: tc,
      useTailscaleCert: true,
    });
    expect(tc.mock.refresh).toHaveBeenCalledTimes(1);
    expect(remote.tailscaleCert()).toBe(tc);
    expect(await peer(NAME)).toBe(tsPems.fingerprint);
    // A phone that pairs by IP sends no SNI and sees what it pinned.
    expect(await peer()).toBe(hostCert.fingerprint);
    expect(await peer("other.example")).toBe(hostCert.fingerprint);
  });

  it("a certificate loaded or dropped later applies without rebinding", async () => {
    const tc = stub();
    const { remote } = await start({
      addresses: () => [TS],
      tailscaleCert: tc,
    });
    expect(await peer(NAME)).toBe(hostCert.fingerprint);
    await tc.mock.refresh();
    expect(await peer(NAME)).toBe(tsPems.fingerprint);
    await tc.mock.drop();
    expect(await peer(NAME)).toBe(hostCert.fingerprint);
    expect(remote.status()).toEqual([{ address: "127.0.0.1", error: null }]);
  });

  it("a LAN listener never consults it", async () => {
    const tc = stub();
    await start({
      addresses: () => [LOCAL],
      tailscaleCert: tc,
      useTailscaleCert: true,
    });
    expect(await peer(NAME)).toBe(hostCert.fingerprint);
    expect(tc.mock.contextFor).not.toHaveBeenCalled();
  });

  it("with the switch off apply drops it and runs no refresh", async () => {
    const tc = stub();
    await start({ addresses: () => [TS], tailscaleCert: tc });
    expect(tc.mock.drop).toHaveBeenCalled();
    expect(tc.mock.refresh).not.toHaveBeenCalled();
  });

  it("the switch off drops it even while remote access is off", async () => {
    const tc = stub();
    await start({ enabled: false, tailscaleCert: tc });
    expect(tc.mock.drop).toHaveBeenCalled();
    expect(tc.mock.refresh).not.toHaveBeenCalled();
  });

  it("refreshes once a day on resync, and again after a restart", async () => {
    let now = 1_000_000;
    const tc = stub();
    const { remote } = await start({
      addresses: () => [TS],
      tailscaleCert: tc,
      useTailscaleCert: true,
      now: () => now,
    });
    now += 24 * 3600_000 - 1;
    await remote.apply();
    expect(tc.mock.refresh).toHaveBeenCalledTimes(1);
    now += 1;
    await remote.apply();
    expect(tc.mock.refresh).toHaveBeenCalledTimes(2);
    cfg = { ...cfg, enabled: false };
    await remote.apply();
    cfg = { ...cfg, enabled: true };
    await remote.apply();
    expect(tc.mock.refresh).toHaveBeenCalledTimes(3);
  });

  it("a hung refresh does not hold up turning remote access off", async () => {
    const tc = stub();
    const hung = new Promise<void>(() => {});
    tc.mock.refresh.mockImplementation(() => hung);
    const { remote } = await start({
      addresses: () => [TS],
      tailscaleCert: tc,
      useTailscaleCert: true,
    });
    expect(tc.mock.refresh).toHaveBeenCalledTimes(1);
    cfg = { ...cfg, enabled: false };
    await remote.apply();
    expect(remote.status()).toEqual([]);
  });

  it("reports whether a Tailscale address is bound", async () => {
    const tc = stub();
    const { remote } = await start({
      addresses: () => [TS],
      tailscaleCert: tc,
    });
    expect(remote.tailscaleBound()).toBe(true);
    await remote.stop();
    const lan = await start({ addresses: () => [LOCAL], tailscaleCert: tc });
    expect(lan.remote.tailscaleBound()).toBe(false);
  });

  it("a Tailscale address that failed to bind does not count", async (ctx) => {
    const blocker = net.createServer();
    const bound = await new Promise<boolean>((resolve) => {
      blocker.once("error", () => resolve(false));
      blocker.listen(0, "127.0.0.2", () => resolve(true));
    });
    if (!bound) ctx.skip();
    cleanups.push(() => new Promise((r) => blocker.close(() => r())));
    const port = (blocker.address() as net.AddressInfo).port;
    const { remote } = await start({
      addresses: () => [LOCAL, { ...TS, address: "127.0.0.2" }],
      tailscaleCert: stub(),
    });
    cfg.port = port;
    await remote.apply();
    expect(remote.tailscaleBound()).toBe(false);
  });

  it("switching off drops again after a refresh while remote access was off", async () => {
    const tc = stub();
    const { remote } = await start({ enabled: false, tailscaleCert: tc });
    expect(tc.mock.drop).toHaveBeenCalledTimes(1);
    cfg = { ...cfg, tailscaleCert: true };
    await remote.apply();
    // A refresh from elsewhere (Settings' "Check again") loads it.
    await tc.mock.refresh();
    cfg = { ...cfg, tailscaleCert: false };
    await remote.apply();
    expect(tc.mock.drop).toHaveBeenCalledTimes(2);
  });

  it("retries on each resync until usable, then once a day", async () => {
    let now = 1_000_000;
    const tc = stub();
    const load = tc.mock.refresh.getMockImplementation()!;
    // Tailscale not up yet: the refresh fails and nothing loads.
    tc.mock.refresh.mockImplementation(async () => {});
    const { remote } = await start({
      addresses: () => [TS],
      tailscaleCert: tc,
      useTailscaleCert: true,
      now: () => now,
    });
    expect(tc.mock.refresh).toHaveBeenCalledTimes(1);
    now += 30_000;
    tc.mock.refresh.mockImplementation(load);
    await remote.apply();
    expect(tc.mock.refresh).toHaveBeenCalledTimes(2);
    expect(await peer(NAME)).toBe(tsPems.fingerprint);
    now += 3600_000;
    await remote.apply();
    expect(tc.mock.refresh).toHaveBeenCalledTimes(2);
    now += 24 * 3600_000;
    await remote.apply();
    expect(tc.mock.refresh).toHaveBeenCalledTimes(3);
  });

  it("turning the switch on refreshes at once", async () => {
    const tc = stub();
    const { remote } = await start({
      addresses: () => [TS],
      tailscaleCert: tc,
    });
    cfg = { ...cfg, tailscaleCert: true };
    await remote.apply();
    expect(tc.mock.refresh).toHaveBeenCalledTimes(1);
  });
});

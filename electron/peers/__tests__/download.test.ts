// downloadPeerFile against a real host server, for what the IPC tests cannot
// reach: a body that stalls part-way and the order of the checks.
import fs from "node:fs";
import https from "node:https";
import type net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerRecord } from "../../core/appConfig.js";
import { loadOrCreateCert } from "../../remote/cert.js";
import { remoteWorkspaceId } from "../../../shared/workspaceIds.js";
import { PeerClient } from "../client.js";
import { downloadPeerFile, type PeerDownloadDeps } from "../download.js";

const P = "3f2b8c1e-9a4d-4e6f-8b1a-2c3d4e5f6a7b";

let dir = "";
let host: https.Server;
let client: PeerClient;
let behavior: (res: import("node:http").ServerResponse) => void;

const peer = {
  id: P,
  name: "study-pc",
  workspaces: [{ id: "ab12", name: "Movies" }],
} as PeerRecord;

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-download-"));
  const cert = await loadOrCreateCert(path.join(dir, "cert"));
  host = https.createServer({ key: cert.key, cert: cert.cert }, (_req, res) =>
    behavior(res),
  );
  await new Promise<void>((r) => host.listen(0, "127.0.0.1", r));
  client = new PeerClient({
    addresses: ["127.0.0.1"],
    port: (host.address() as net.AddressInfo).port,
    fingerprint: cert.fingerprint,
    token: "t",
    lastGood: null,
  });
});

afterEach(async () => {
  host.closeAllConnections();
  await new Promise((r) => host.close(r));
  fs.rmSync(dir, { recursive: true, force: true });
});

function deps(over: Partial<PeerDownloadDeps> = {}): PeerDownloadDeps {
  return {
    peers: () => [peer],
    client: () => client,
    report: vi.fn(),
    chooseFile: vi.fn(async () => path.join(dir, "out.mp4")),
    downloadsDir: () => dir,
    ...over,
  };
}

const input = {
  workspaceId: remoteWorkspaceId(P, "ab12"),
  fileId: 7,
  name: "clip.mp4",
};

const partFiles = () => fs.readdirSync(dir).filter((f) => f.endsWith(".part"));

describe("downloadPeerFile", () => {
  it("gives up on a body that stops arriving and leaves no partial file", async () => {
    behavior = (res) => {
      res.writeHead(200, { "Content-Length": "100" });
      res.write("part"); // and then nothing more
    };
    const d = deps({ idleTimeoutMs: 100 });
    await expect(downloadPeerFile(d, input)).rejects.toThrow(/study-pc/);
    expect(d.report).toHaveBeenCalledWith(P, "timeout");
    expect(fs.existsSync(path.join(dir, "out.mp4"))).toBe(false);
    expect(partFiles()).toEqual([]);
  });

  it("says the host stopped when the connection drops mid-file", async () => {
    behavior = (res) => {
      res.writeHead(200, { "Content-Length": "100" });
      res.write("part", () => res.socket?.destroy());
    };
    const d = deps();
    await expect(downloadPeerFile(d, input)).rejects.toThrow(
      "study-pc stopped sending the file",
    );
    expect(d.report).toHaveBeenCalledWith(P, "offline");
    expect(partFiles()).toEqual([]);
  });

  it("keeps this PC's own error when the file cannot be written", async () => {
    behavior = (res) => res.end("whole file");
    const d = deps({
      chooseFile: vi.fn(async () => path.join(dir, "missing", "out.mp4")),
    });
    await expect(downloadPeerFile(d, input)).rejects.toThrow(/ENOENT/);
    expect(d.report).not.toHaveBeenCalled();
  });

  it("fails for an unconnected PC without asking where to save", async () => {
    const d = deps({ client: () => null });
    await expect(downloadPeerFile(d, input)).rejects.toThrow(
      "study-pc is not connected",
    );
    expect(d.chooseFile).not.toHaveBeenCalled();
  });
});

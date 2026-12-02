import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import selfsigned from "selfsigned";
import fsp from "node:fs/promises";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { Exec } from "../tailscale.js";
import { TailscaleCert } from "../tailscaleCert.js";

const NAME = "arch-desk.taila770d4.ts.net";

let pems: { key: string; cert: string; validTo: number; fingerprint: string };
let dir: string;

beforeAll(async () => {
  const notBeforeDate = new Date();
  const notAfterDate = new Date(notBeforeDate.getTime() + 90 * 86_400_000);
  const g = await selfsigned.generate([{ name: "commonName", value: NAME }], {
    keySize: 2048,
    algorithm: "sha256",
    notBeforeDate,
    notAfterDate,
  });
  const x = new crypto.X509Certificate(g.cert);
  pems = {
    key: g.private,
    cert: g.cert,
    validTo: Date.parse(x.validTo),
    fingerprint: x.fingerprint256,
  };
});

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-ts-cert-"));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const RUNNING = JSON.stringify({
  BackendState: "Running",
  Self: { DNSName: `${NAME}.` },
  CertDomains: [NAME],
});

/** A fake CLI: `status` reports the name, `cert` writes the test pair. */
function fakeExec(
  over: { status?: () => Promise<string>; cert?: () => Promise<void> } = {},
): Exec & { calls: string[][] } {
  const calls: string[][] = [];
  const exec = async (_file: string, args: string[]) => {
    calls.push(args);
    if (args[0] === "status") {
      return {
        stdout: await (over.status ?? (async () => RUNNING))(),
        stderr: "",
      };
    }
    await over.cert?.();
    fs.writeFileSync(args[args.indexOf("--cert-file") + 1], pems.cert);
    fs.writeFileSync(args[args.indexOf("--key-file") + 1], pems.key);
    return { stdout: "", stderr: "" };
  };
  return Object.assign(exec, { calls });
}

function denied(): Promise<never> {
  return Promise.reject(
    Object.assign(new Error("exit 1"), {
      code: 1,
      stderr: "Access denied: cert access denied\n",
    }),
  );
}

function holder(exec: Exec, now = () => Date.now()) {
  return new TailscaleCert({
    dir,
    exec,
    findCli: async () => "/usr/bin/tailscale",
    now,
  });
}

const certFile = () => path.join(dir, "remote-ts-cert.pem");
const keyFile = () => path.join(dir, "remote-ts-key.pem");

describe("TailscaleCert", () => {
  it("a successful refresh loads the certificate for its name only", async () => {
    const exec = fakeExec();
    const tc = holder(exec);
    await tc.refresh();
    expect(exec.calls[1]).toEqual([
      "cert",
      "--cert-file",
      certFile(),
      "--key-file",
      keyFile(),
      NAME,
    ]);
    expect(tc.usable()).toEqual({ name: NAME });
    expect(tc.contextFor(NAME)).not.toBeNull();
    // SNI arrives in any case and can carry a trailing dot.
    expect(tc.contextFor(`${NAME.toUpperCase()}.`)).not.toBeNull();
    expect(tc.contextFor("other.ts.net")).toBeNull();
    expect(tc.contextFor(undefined)).toBeNull();
    expect(tc.status(true, true, true)).toEqual({
      reason: "in-use",
      name: NAME,
      expiresAt: pems.validTo,
      message: null,
    });
  });

  it("an expired certificate is not usable", async () => {
    let now = Date.now();
    const tc = holder(fakeExec(), () => now);
    await tc.refresh();
    now = pems.validTo + 1;
    expect(tc.usable()).toBeNull();
    expect(tc.contextFor(NAME)).toBeNull();
    expect(tc.status(true, true, true).reason).not.toBe("in-use");
  });

  it("a failed refresh keeps the loaded certificate and records the message", async () => {
    let fail = false;
    const tc = holder(
      fakeExec({ cert: () => (fail ? denied() : Promise.resolve()) }),
    );
    await tc.refresh();
    fail = true;
    await tc.refresh();
    expect(tc.usable()).toEqual({ name: NAME });
    expect(tc.status(true, true, true)).toEqual({
      reason: "in-use",
      name: NAME,
      expiresAt: pems.validTo,
      message: "Access denied: cert access denied",
    });
  });

  it("a failed refresh drops a certificate that has expired", async () => {
    let now = Date.now();
    let fail = false;
    const tc = holder(
      fakeExec({ cert: () => (fail ? denied() : Promise.resolve()) }),
      () => now,
    );
    await tc.refresh();
    fail = true;
    now = pems.validTo + 1;
    await tc.refresh();
    expect(tc.status(true, true, true)).toEqual({
      reason: "not-permitted",
      name: null,
      expiresAt: null,
      message: "Access denied: cert access denied",
    });
  });

  it("concurrent refreshes share one run", async () => {
    const exec = fakeExec();
    const tc = holder(exec);
    await Promise.all([tc.refresh(), tc.refresh()]);
    expect(exec.calls.filter((a) => a[0] === "cert")).toHaveLength(1);
  });

  it("drop during a running refresh leaves no files and nothing loaded", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const tc = holder(fakeExec({ cert: () => gate }));
    const refreshing = tc.refresh();
    // Let the refresh reach the cert call before dropping.
    await new Promise((r) => setTimeout(r, 10));
    const dropping = tc.drop();
    release();
    await Promise.all([refreshing, dropping]);
    expect(tc.usable()).toBeNull();
    expect(tc.contextFor(NAME)).toBeNull();
    expect(fs.existsSync(certFile())).toBe(false);
    expect(fs.existsSync(keyFile())).toBe(false);
  });

  it("a refresh started while drop is finishing is dropped too", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let calls = 0;
    const tc = holder(
      fakeExec({ cert: () => (++calls === 1 ? gate : Promise.resolve()) }),
    );
    const first = tc.refresh();
    await new Promise((r) => setTimeout(r, 10));
    const dropping = tc.drop();
    release();
    await first;
    // drop has seen the first run end; a second one starts before it is done.
    const second = tc.refresh();
    await Promise.all([second, dropping]);
    expect(calls).toBe(2);
    expect(tc.usable()).toBeNull();
    expect(fs.existsSync(certFile())).toBe(false);
    expect(fs.existsSync(keyFile())).toBe(false);
  });

  it("a refresh that starts and ends while drop deletes the files is dropped too", async () => {
    const tc = holder(fakeExec());
    await tc.refresh();
    // Deleting is slow (Windows): a whole refresh fits in it.
    const rm = fsp.rm.bind(fsp);
    let second: Promise<void> | null = null;
    const spy = vi.spyOn(fsp, "rm").mockImplementation(async (...args) => {
      second ??= tc.refresh();
      await second;
      return rm(...args);
    });
    try {
      await tc.drop();
    } finally {
      spy.mockRestore();
    }
    expect(tc.usable()).toBeNull();
    expect(fs.existsSync(certFile())).toBe(false);
    expect(fs.existsSync(keyFile())).toBe(false);
  });

  it("is not in use while no Tailscale address is bound", async () => {
    const tc = holder(fakeExec());
    await tc.refresh();
    expect(tc.status(true, true, false)).toEqual({
      reason: "not-connected",
      name: null,
      expiresAt: null,
      message: null,
    });
  });

  it("drop with no files is fine", async () => {
    await expect(holder(fakeExec()).drop()).resolves.toBeUndefined();
  });

  it("status reasons", async () => {
    const tc = holder(fakeExec());
    expect(tc.status(true, false, true).reason).toBe("off");
    expect(tc.status(false, true, true).reason).toBe("waiting");
    // Not refreshed yet: it starts with the server.
    expect(tc.status(true, true, true).reason).toBe("waiting");

    const missing = new TailscaleCert({
      dir,
      exec: fakeExec(),
      findCli: async () => null,
    });
    await missing.refresh();
    expect(missing.status(true, true, true)).toMatchObject({
      reason: "not-found",
      name: null,
      expiresAt: null,
    });

    const stopped = holder(
      fakeExec({
        status: async () => JSON.stringify({ BackendState: "Stopped" }),
      }),
    );
    await stopped.refresh();
    expect(stopped.status(true, true, true).reason).toBe("not-connected");

    const broken = holder(fakeExec({ cert: () => Promise.resolve() }));
    // A cert call that "succeeds" without writing a readable pair.
    fs.mkdirSync(certFile());
    await broken.refresh();
    expect(broken.status(true, true, true).reason).toBe("error");
  });
});

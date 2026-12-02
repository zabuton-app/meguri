import { describe, expect, it, vi } from "vitest";
import {
  fetchTailscaleCert,
  findTailscale,
  tailscaleName,
  type Exec,
} from "../tailscale.js";

const existsIn = (paths: string[]) => async (p: string) => paths.includes(p);

describe("findTailscale", () => {
  it("prefers a PATH hit", async () => {
    const found = await findTailscale({
      platform: "linux",
      env: { PATH: "/opt/bin:/home/u/bin" },
      exists: existsIn(["/home/u/bin/tailscale", "/usr/bin/tailscale"]),
    });
    expect(found).toBe("/home/u/bin/tailscale");
  });

  it("falls back to the Linux install paths", async () => {
    const found = await findTailscale({
      platform: "linux",
      env: { PATH: "/opt/bin" },
      exists: existsIn(["/usr/local/bin/tailscale"]),
    });
    expect(found).toBe("/usr/local/bin/tailscale");
  });

  it("falls back to the macOS app bundle", async () => {
    const app = "/Applications/Tailscale.app/Contents/MacOS/Tailscale";
    const found = await findTailscale({
      platform: "darwin",
      env: { PATH: "/usr/bin" },
      exists: existsIn([app]),
    });
    expect(found).toBe(app);
  });

  it("falls back to Homebrew and the standalone CLI on macOS", async () => {
    for (const cli of [
      "/opt/homebrew/bin/tailscale",
      "/usr/local/bin/tailscale",
    ]) {
      const found = await findTailscale({
        platform: "darwin",
        env: { PATH: "/usr/bin" },
        exists: existsIn([cli]),
      });
      expect(found).toBe(cli);
    }
  });

  it("ignores relative PATH entries", async () => {
    const found = await findTailscale({
      platform: "linux",
      env: { PATH: ".:bin" },
      exists: existsIn(["tailscale", "bin/tailscale"]),
    });
    expect(found).toBeNull();
  });

  it("looks for tailscale.exe under ProgramFiles on Windows", async () => {
    const exe = "C:\\Program Files\\Tailscale\\tailscale.exe";
    const found = await findTailscale({
      platform: "win32",
      env: { ProgramFiles: "C:\\Program Files", PATH: "C:\\Windows" },
      exists: existsIn([exe]),
    });
    expect(found).toBe(exe);
  });

  it("finds tailscale.exe on the Windows PATH", async () => {
    const exe = "D:\\ts\\tailscale.exe";
    const found = await findTailscale({
      platform: "win32",
      env: { Path: "C:\\Windows;D:\\ts" },
      exists: existsIn([exe]),
    });
    expect(found).toBe(exe);
  });

  it("returns null when nothing exists", async () => {
    const found = await findTailscale({
      platform: "linux",
      env: { PATH: "/opt/bin" },
      exists: existsIn([]),
    });
    expect(found).toBeNull();
  });
});

const ok =
  (stdout: string): Exec =>
  async () => ({ stdout, stderr: "" });
const status = (over: object = {}) =>
  JSON.stringify({
    BackendState: "Running",
    Self: { DNSName: "Arch-Desk.taila770d4.ts.net." },
    CertDomains: ["arch-desk.taila770d4.ts.net"],
    ...over,
  });

describe("tailscaleName", () => {
  it("returns the lowercased name without the trailing dot", async () => {
    const exec = vi.fn(ok(status()));
    const r = await tailscaleName(exec, "/usr/bin/tailscale");
    expect(r).toEqual({ ok: true, name: "arch-desk.taila770d4.ts.net" });
    // Only this machine: a large tailnet's peers would overflow the output.
    expect(exec).toHaveBeenCalledWith("/usr/bin/tailscale", [
      "status",
      "--json",
      "--peers=false",
    ]);
  });

  it("reports not-connected unless the backend is Running", async () => {
    const r = await tailscaleName(
      ok(status({ BackendState: "Stopped" })),
      "ts",
    );
    expect(r).toMatchObject({ ok: false, reason: "not-connected" });
  });

  it("reports https-disabled when the name is not a cert domain", async () => {
    const r = await tailscaleName(ok(status({ CertDomains: [] })), "ts");
    expect(r).toMatchObject({ ok: false, reason: "https-disabled" });
    const missing = await tailscaleName(
      ok(status({ CertDomains: undefined })),
      "ts",
    );
    expect(missing).toMatchObject({ ok: false, reason: "https-disabled" });
  });

  it("reports error for a name that is not a DNS name", async () => {
    for (const bad of ["-x.ts.net", "a.ts.net/evil", "user@a.ts.net", "a"]) {
      const r = await tailscaleName(
        ok(status({ Self: { DNSName: bad }, CertDomains: [bad] })),
        "ts",
      );
      expect(r).toMatchObject({ ok: false, reason: "error" });
    }
  });

  it("reports not-connected when tailscaled is not running", async () => {
    const exec: Exec = async () => {
      throw Object.assign(new Error("Command failed"), {
        code: 1,
        stderr:
          "failed to connect to local tailscaled; it doesn't appear to be running\n",
      });
    };
    const r = await tailscaleName(exec, "ts");
    expect(r).toMatchObject({ ok: false, reason: "not-connected" });
  });

  it("reports error for invalid JSON", async () => {
    const r = await tailscaleName(ok("not json"), "ts");
    expect(r).toMatchObject({ ok: false, reason: "error" });
  });

  it("reports not-found when the binary is missing", async () => {
    const exec: Exec = async () => {
      throw Object.assign(new Error("spawn ts ENOENT"), { code: "ENOENT" });
    };
    const r = await tailscaleName(exec, "ts");
    expect(r).toMatchObject({ ok: false, reason: "not-found" });
  });
});

describe("fetchTailscaleCert", () => {
  const fail =
    (stderr: string): Exec =>
    async () => {
      throw Object.assign(new Error("Command failed"), { code: 1, stderr });
    };

  it("passes exactly the cert arguments", async () => {
    const exec = vi.fn(ok(""));
    const r = await fetchTailscaleCert(
      exec,
      "ts",
      "a.ts.net",
      "/c.pem",
      "/k.pem",
    );
    expect(r).toEqual({ ok: true });
    expect(exec).toHaveBeenCalledWith("ts", [
      "cert",
      "--cert-file",
      "/c.pem",
      "--key-file",
      "/k.pem",
      "a.ts.net",
    ]);
  });

  it("maps access denied to not-permitted", async () => {
    const r = await fetchTailscaleCert(
      fail("Access denied: cert access denied\n"),
      "ts",
      "a.ts.net",
      "/c",
      "/k",
    );
    expect(r).toMatchObject({ ok: false, reason: "not-permitted" });
  });

  it("maps 'must be root' to not-permitted", async () => {
    const r = await fetchTailscaleCert(
      fail("you must be root to use this"),
      "ts",
      "a.ts.net",
      "/c",
      "/k",
    );
    expect(r).toMatchObject({ ok: false, reason: "not-permitted" });
  });

  it("maps other failures to error with the first stderr line", async () => {
    const r = await fetchTailscaleCert(
      fail("rate limited\nsecond line"),
      "ts",
      "a.ts.net",
      "/c",
      "/k",
    );
    expect(r).toEqual({ ok: false, reason: "error", message: "rate limited" });
  });
});

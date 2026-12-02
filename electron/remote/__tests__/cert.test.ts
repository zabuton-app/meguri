import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadOrCreateCert } from "../cert.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "meguri-cert-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("loadOrCreateCert", () => {
  it("creates a key and certificate once and reuses them", async () => {
    const first = await loadOrCreateCert(dir);
    expect(first.fingerprint).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    expect(first.key).toContain("PRIVATE KEY");
    const second = await loadOrCreateCert(dir);
    expect(second.fingerprint).toBe(first.fingerprint);
  });

  it.skipIf(process.platform === "win32")(
    "the key file is private",
    async () => {
      await loadOrCreateCert(dir);
      expect(statSync(join(dir, "remote-key.pem")).mode & 0o077).toBe(0);
    },
  );
});

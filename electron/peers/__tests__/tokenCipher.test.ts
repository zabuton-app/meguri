import { describe, expect, it } from "vitest";
import { electronTokenCipher } from "../tokenCipher.js";

function fakeSafe(over: { available?: boolean; backend?: string } = {}) {
  return {
    isEncryptionAvailable: () => over.available ?? true,
    getSelectedStorageBackend: () => over.backend ?? "gnome_libsecret",
    encryptString: (s: string) => Buffer.from(`enc:${s}`),
    decryptString: (b: Buffer) => {
      const s = b.toString();
      if (!s.startsWith("enc:")) throw new Error("cannot decrypt");
      return s.slice(4);
    },
  };
}

describe("electronTokenCipher", () => {
  it("round-trips a token through safe storage", () => {
    const c = electronTokenCipher(fakeSafe(), "linux");
    expect(c.encrypted()).toBe(true);
    const sealed = c.seal("secret");
    expect(sealed.scheme).toBe("safe");
    expect(sealed.value).not.toContain("secret");
    expect(c.open(sealed)).toBe("secret");
  });

  it("stores plain when the Linux backend is basic_text", () => {
    const c = electronTokenCipher(fakeSafe({ backend: "basic_text" }), "linux");
    expect(c.encrypted()).toBe(false);
    const sealed = c.seal("secret");
    expect(sealed).toEqual({ scheme: "plain", value: "secret" });
    expect(c.open(sealed)).toBe("secret");
  });

  it("stores plain when encryption is unavailable", () => {
    const c = electronTokenCipher(fakeSafe({ available: false }), "darwin");
    expect(c.encrypted()).toBe(false);
    expect(c.seal("t").scheme).toBe("plain");
  });

  it("ignores basic_text off Linux", () => {
    const c = electronTokenCipher(fakeSafe({ backend: "basic_text" }), "win32");
    expect(c.encrypted()).toBe(true);
  });

  it("returns null for a token that cannot be decrypted", () => {
    const c = electronTokenCipher(fakeSafe(), "linux");
    const bad = {
      scheme: "safe" as const,
      value: Buffer.from("x").toString("base64"),
    };
    expect(c.open(bad)).toBeNull();
  });
});

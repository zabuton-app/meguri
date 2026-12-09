import { describe, expect, it } from "vitest";
import { PairingCodes } from "../pairing.js";

describe("PairingCodes", () => {
  it("a secret redeems once", () => {
    const codes = new PairingCodes();
    const { secret } = codes.start();
    expect(secret).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(codes.redeem(secret)).toBe(true);
    expect(codes.redeem(secret)).toBe(false);
  });

  it("a secret expires after 5 minutes", () => {
    let now = 1_000;
    const codes = new PairingCodes(() => now);
    const { secret, expiresAt } = codes.start();
    expect(expiresAt).toBe(1_000 + 300_000);
    now = expiresAt + 1;
    expect(codes.redeem(secret)).toBe(false);
  });

  it("start replaces the previous secret", () => {
    const codes = new PairingCodes();
    const first = codes.start().secret;
    const second = codes.start().secret;
    expect(codes.redeem(first)).toBe(false);
    expect(codes.redeem(second)).toBe(true);
  });

  it("wrong secrets do not drop the secret", () => {
    const codes = new PairingCodes();
    const { secret } = codes.start();
    for (let i = 0; i < 12; i++) expect(codes.redeem("wrong")).toBe(false);
    expect(codes.redeem(secret)).toBe(true);
  });

  it("clear drops the secret", () => {
    const codes = new PairingCodes();
    const { secret } = codes.start();
    codes.clear();
    expect(codes.redeem(secret)).toBe(false);
  });
});

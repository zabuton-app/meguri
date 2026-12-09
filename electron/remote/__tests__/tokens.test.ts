import { describe, expect, it } from "vitest";
import type { RemoteDevice } from "../../core/appConfig.js";
import { findDevice, hashToken, newToken } from "../tokens.js";

const device = (token: string, id: string): RemoteDevice => ({
  id,
  name: id,
  tokenHash: hashToken(token),
  createdAt: 1,
  lastSeenAt: 1,
  lastAddress: null,
  address: null,
  kind: "phone" as const,
});

describe("tokens", () => {
  it("newToken returns 43 base64url chars", () => {
    expect(newToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newToken()).not.toBe(newToken());
  });

  it("findDevice matches by hash and returns null for an unknown token", () => {
    const a = newToken();
    const b = newToken();
    const devices = [device(a, "a"), device(b, "b")];
    expect(findDevice(devices, b)?.id).toBe("b");
    expect(findDevice(devices, newToken())).toBeNull();
    expect(findDevice(devices, "")).toBeNull();
  });
});

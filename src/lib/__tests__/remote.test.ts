import { describe, expect, it } from "vitest";
import { isRemoteId, peerInitials, peerStatusTone } from "@/lib/remote";

const PEER = "123e4567-e89b-12d3-a456-426614174000";

describe("isRemoteId", () => {
  it("is true only for remote IDs that parse", () => {
    expect(isRemoteId(`remote:${PEER}:abc123`)).toBe(true);
    expect(isRemoteId(`remote:${PEER}:__all__`)).toBe(true);
    expect(isRemoteId("remote:nope")).toBe(false);
    expect(isRemoteId("0123456789abcdef")).toBe(false);
    expect(isRemoteId("__all__")).toBe(false);
    expect(isRemoteId(null)).toBe(false);
    expect(isRemoteId(undefined)).toBe(false);
  });
});

describe("peerInitials", () => {
  it.each([
    ["study-pc", "SP"],
    ["Living room", "LR"],
    ["書斎", "書斎"],
    ["🎬 media", "🎬M"],
    ["🎬🎞️x", "🎬🎞️"],
    ["", "?"],
    ["   ", "?"],
  ])("%j -> %j", (name, expected) => {
    expect(peerInitials(name)).toBe(expected);
  });
});

describe("peerStatusTone", () => {
  it("maps every status to one tone", () => {
    expect(peerStatusTone("online")).toBe("ok");
    expect(peerStatusTone("offline")).toBe("offline");
    expect(peerStatusTone("unauthorized")).toBe("error");
    expect(peerStatusTone("cert_changed")).toBe("error");
    expect(peerStatusTone("host_old")).toBe("old");
    expect(peerStatusTone("client_old")).toBe("old");
    expect(peerStatusTone("checking")).toBe("checking");
  });
});

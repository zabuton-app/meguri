import { describe, expect, it } from "vitest";
import {
  decodePeerCode,
  encodePeerCode,
  type PeerCode,
} from "../../../shared/peerCode.js";

const code: PeerCode = {
  v: 1,
  name: "arch-desk",
  addresses: ["192.168.1.5", "fd00::5"],
  port: 50000,
  secret: "abc_DEF-123",
  fingerprint: "AA:BB:CC",
  expiresAt: 1_800_000_000_000,
};

const raw = (payload: unknown) =>
  "meguri-pair:" + Buffer.from(JSON.stringify(payload)).toString("base64url");

describe("peer code", () => {
  it("round-trips", () => {
    expect(decodePeerCode(encodePeerCode(code))).toEqual({ ok: true, code });
  });

  it("decodes a code with whitespace and a trailing period", () => {
    const text = encodePeerCode(code);
    const messy = ` ${text.slice(0, 20)}\n${text.slice(20, 40)} \t${text.slice(40)}.`;
    expect(decodePeerCode(messy)).toEqual({ ok: true, code });
  });

  it("rejects text that is not a code", () => {
    expect(decodePeerCode("hello")).toEqual({ ok: false, reason: "format" });
    expect(decodePeerCode("meguri-pair:%%%")).toEqual({
      ok: false,
      reason: "format",
    });
  });

  it("reports another version as such", () => {
    expect(decodePeerCode(raw({ ...code, v: 2 }))).toEqual({
      ok: false,
      reason: "version",
    });
  });

  it("rejects a 70-character name", () => {
    expect(decodePeerCode(raw({ ...code, name: "x".repeat(70) }))).toEqual({
      ok: false,
      reason: "format",
    });
  });

  it("rejects an out-of-range port and an empty address list", () => {
    expect(decodePeerCode(raw({ ...code, port: 80 })).ok).toBe(false);
    expect(decodePeerCode(raw({ ...code, addresses: [] })).ok).toBe(false);
  });
});

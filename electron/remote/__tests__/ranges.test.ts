import { describe, expect, it } from "vitest";
import { isAllowedAddress, listenAddresses } from "../ranges.js";

describe("isAllowedAddress", () => {
  it.each([
    "10.0.0.1",
    "172.16.5.4",
    "172.31.255.255",
    "192.168.1.10",
    "169.254.3.3",
    "100.64.0.1",
    "100.127.255.254",
    "fd12::1",
    "fe80::1%eth0",
    "fd7a:115c:a1e0::5",
    "::ffff:192.168.0.2",
  ])("allows %s", (a) => expect(isAllowedAddress(a)).toBe(true));

  it.each([
    "127.0.0.1",
    "::1",
    "8.8.8.8",
    "172.32.0.1",
    "100.128.0.1",
    "2001:db8::1",
    "::ffff:8.8.8.8",
    "not-an-ip",
    "",
  ])("refuses %s", (a) => expect(isAllowedAddress(a)).toBe(false));
});

describe("listenAddresses", () => {
  it("lists Tailscale first and gives link-local its zone", () => {
    const got = listenAddresses({
      eth0: [
        { address: "192.168.1.5", family: "IPv4", internal: false } as never,
        {
          address: "fe80::1",
          family: "IPv6",
          internal: false,
          scopeid: 2,
        } as never,
      ],
      lo: [{ address: "127.0.0.1", family: "IPv4", internal: true } as never],
      tailscale0: [
        { address: "100.100.1.2", family: "IPv4", internal: false } as never,
      ],
      wan: [
        { address: "203.0.113.9", family: "IPv4", internal: false } as never,
      ],
    });
    expect(got.map((a) => a.address)).toEqual([
      "100.100.1.2",
      "192.168.1.5",
      "fe80::1%2",
    ]);
    expect(got[0].tailscale).toBe(true);
    expect(got[2].linkLocal).toBe(true);
  });
});

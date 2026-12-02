import { describe, expect, it } from "vitest";
import { isAllowedAddress, listenAddresses, scanAddresses } from "../ranges.js";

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
  const v4 = (address: string) =>
    ({ address, family: "IPv4", internal: false }) as never;
  const v6 = (address: string, scopeid = 0) =>
    ({ address, family: "IPv6", internal: false, scopeid }) as never;

  it("lists Tailscale first, with each address's interface", () => {
    const got = listenAddresses({
      enp8s0: [v4("192.168.1.5")],
      lo: [{ address: "127.0.0.1", family: "IPv4", internal: true } as never],
      tailscale0: [v4("100.100.1.2"), v6("fd7a:115c:a1e0::1")],
      wan: [v4("203.0.113.9")],
    });
    expect(got).toEqual([
      {
        address: "100.100.1.2",
        family: 4,
        tailscale: true,
        iface: "tailscale0",
      },
      {
        address: "fd7a:115c:a1e0::1",
        family: 6,
        tailscale: true,
        iface: "tailscale0",
      },
      { address: "192.168.1.5", family: 4, tailscale: false, iface: "enp8s0" },
    ]);
  });

  it("keeps real interfaces whose names only look virtual", () => {
    const scan = scanAddresses({
      bridge0: [v4("192.168.1.5")],
      bridge100: [v4("192.168.2.1")],
      "Bridged LAN": [v4("192.168.3.4")],
      br0: [v4("192.168.4.4")],
      Tailscale: [v4("100.64.0.9")],
      utun3: [v6("fd7a:115c:a1e0::9")],
      "vEthernet (External Switch)": [v4("10.0.0.7")],
    });
    expect(scan.addresses).toHaveLength(7);
    expect(scan.skipped).toBe(0);
  });

  it("skips Hyper-V's own switches, WSL's included", () => {
    const scan = scanAddresses({
      "vEthernet (WSL (Hyper-V firewall))": [v4("172.20.0.1")],
      "vEthernet (Default Switch)": [v4("172.21.0.1")],
      "VirtualBox Host-Only Ethernet Adapter": [v4("192.168.56.1")],
    });
    expect(scan.addresses).toEqual([]);
    expect(scan.skipped).toBe(3);
  });

  it("skips virtual interfaces and link-local addresses, and counts them", () => {
    const scan = scanAddresses({
      enp8s0: [v4("192.168.11.5"), v6("fe80::1", 2)],
      docker0: [v4("172.16.0.1")],
      "br-6152eeeb2ac1": [v4("192.168.176.1")],
      veth26b1c14: [v6("fe80::2", 7)],
      virbr0: [v4("192.168.122.1")],
      "vEthernet (WSL)": [v4("172.20.0.1")],
      "vEthernet (Default Switch)": [v4("172.21.0.1")],
      "VMware Network Adapter VMnet8": [v4("192.168.50.1")],
      eth1: [v4("169.254.3.4")],
      "vEthernet (External)": [v4("10.0.0.7")],
    });
    expect(scan.addresses.map((a) => `${a.iface} ${a.address}`)).toEqual([
      "enp8s0 192.168.11.5",
      "vEthernet (External) 10.0.0.7",
    ]);
    expect(scan.skipped).toBe(9);
  });
});

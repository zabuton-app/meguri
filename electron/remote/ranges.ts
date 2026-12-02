import net from "node:net";
import os from "node:os";

const V4_RANGES: [string, number][] = [
  ["10.0.0.0", 8],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["169.254.0.0", 16],
  ["100.64.0.0", 10], // CGNAT, which Tailscale uses
];
const V6_RANGES: [string, number][] = [
  ["fc00::", 7],
  ["fe80::", 10],
  ["fd7a:115c:a1e0::", 48], // Tailscale
];

function listOf(v4: [string, number][], v6: [string, number][]): net.BlockList {
  const list = new net.BlockList();
  for (const [a, p] of v4) list.addSubnet(a, p, "ipv4");
  for (const [a, p] of v6) list.addSubnet(a, p, "ipv6");
  return list;
}

const allowed = listOf(V4_RANGES, V6_RANGES);
const tailscale = listOf([["100.64.0.0", 10]], [["fd7a:115c:a1e0::", 48]]);

// Returns the address as a bare IPv4 or IPv6 string, or null if it is neither.
function normalize(
  address: string,
): { ip: string; type: "ipv4" | "ipv6" } | null {
  let ip = address.split("%")[0];
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) ip = mapped[1];
  const family = net.isIP(ip);
  if (family === 0) return null;
  return { ip, type: family === 4 ? "ipv4" : "ipv6" };
}

function matches(list: net.BlockList, address: string): boolean {
  const n = normalize(address);
  return n !== null && list.check(n.ip, n.type);
}

export function isAllowedAddress(address: string): boolean {
  return matches(allowed, address);
}

export interface ListenAddress {
  address: string;
  family: 4 | 6;
  tailscale: boolean;
  /** The network interface it belongs to, as the OS names it. */
  iface: string;
}

// Interfaces no phone reaches: container and VM bridges and their host-only
// adapters, by the names their tools give them. Case-sensitive, so a bridge
// the user named ("bridge0", "Bridged LAN") that carries the LAN stays. On
// Windows, Hyper-V's own switches go too, but not a vEthernet adapter bound
// to a real network (an external switch), which carries the LAN.
const VIRTUAL =
  /^(?:docker|br-|virbr|vmnet|vboxnet|veth|lxcbr|cni|flannel|cali)/;
const VIRTUAL_WINDOWS =
  /^VMware Network Adapter|^VirtualBox Host-Only|^vEthernet \((?:Default Switch|WSL)/i;
const LINK_LOCAL = listOf([["169.254.0.0", 16]], [["fe80::", 10]]);

/**
 * The addresses to listen on: private and Tailscale ones of real interfaces,
 * Tailscale first. Link-local ones are left out (a phone cannot open a URL
 * with a zone), as are virtual interfaces; `skipped` counts both.
 */
export function scanAddresses(
  ifaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces(),
): { addresses: ListenAddress[]; skipped: number } {
  const addresses: ListenAddress[] = [];
  let skipped = 0;
  for (const [iface, infos] of Object.entries(ifaces)) {
    for (const info of infos ?? []) {
      if (info.internal || !isAllowedAddress(info.address)) continue;
      if (
        VIRTUAL.test(iface) ||
        VIRTUAL_WINDOWS.test(iface) ||
        matches(LINK_LOCAL, info.address)
      ) {
        skipped++;
        continue;
      }
      addresses.push({
        address: info.address,
        family: info.family === "IPv6" ? 6 : 4,
        tailscale: matches(tailscale, info.address),
        iface,
      });
    }
  }
  const rank = (a: ListenAddress) => (a.tailscale ? 0 : a.family === 4 ? 1 : 2);
  addresses.sort((a, b) => rank(a) - rank(b));
  return { addresses, skipped };
}

export function listenAddresses(
  ifaces?: NodeJS.Dict<os.NetworkInterfaceInfo[]>,
): ListenAddress[] {
  return scanAddresses(ifaces).addresses;
}

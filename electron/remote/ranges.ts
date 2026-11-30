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
  linkLocal: boolean;
}

export function listenAddresses(
  ifaces: NodeJS.Dict<os.NetworkInterfaceInfo[]> = os.networkInterfaces(),
): ListenAddress[] {
  const out: ListenAddress[] = [];
  for (const infos of Object.values(ifaces)) {
    for (const info of infos ?? []) {
      if (info.internal || !isAllowedAddress(info.address)) continue;
      const family = info.family === "IPv6" ? 6 : 4;
      const linkLocal = family === 6 && /^fe[89ab]/i.test(info.address);
      out.push({
        // A link-local address only binds with its interface's scope id.
        address: linkLocal ? `${info.address}%${info.scopeid}` : info.address,
        family,
        tailscale: matches(tailscale, info.address),
        linkLocal,
      });
    }
  }
  const rank = (a: ListenAddress) => (a.tailscale ? 0 : a.family === 4 ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b));
}

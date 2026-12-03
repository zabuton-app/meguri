// Pairing with a host from the text it shows (see shared/peerCode.ts).
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { decodePeerCode, type PeerCode } from "../../shared/peerCode.js";
import { loadConfig } from "../core/appConfig.js";
import { PeerClient, PeerError } from "./client.js";
import { findPeerByFingerprint, upsertPeer } from "./config.js";
import type { TokenCipher } from "./tokenCipher.js";

const ALL_WORKSPACES = "__all__";
const WorkspacesList = z.object({
  workspaces: z.array(
    z.object({
      id: z.string(),
      label: z.string(),
      emoji: z.string().optional(),
    }),
  ),
});

export type AddPeerFailure =
  | "format"
  | "version"
  | "expired"
  | "unreachable"
  | "rejected"
  | "client_old"
  | "host_old";

export function inspectPeerCode(
  text: string,
  now: number,
):
  | {
      ok: true;
      name: string;
      addressCount: number;
      expiresAt: number;
      knownPeerId: string | null;
    }
  | { ok: false; reason: "format" | "version" | "expired" } {
  const d = decodePeerCode(text);
  if (!d.ok) return d;
  if (d.code.expiresAt <= now) return { ok: false, reason: "expired" };
  const { name, addresses, expiresAt, fingerprint } = d.code;
  return {
    ok: true,
    name,
    addressCount: addresses.length,
    expiresAt,
    knownPeerId: findPeerByFingerprint(fingerprint)?.id ?? null,
  };
}

export async function addPeer(o: {
  text: string;
  thisName: string;
  replaceId?: string;
  cipher: TokenCipher;
  now: number;
}): Promise<
  | { ok: true; peerId: string }
  | { ok: false; reason: AddPeerFailure; tried?: string[] }
> {
  const d = decodePeerCode(o.text);
  if (!d.ok) return d;
  const code = d.code;
  if (code.expiresAt <= o.now) return { ok: false, reason: "expired" };
  try {
    return { ok: true, peerId: await pair(code, o) };
  } catch (e) {
    if (!(e instanceof PeerError)) throw e;
    switch (e.failure) {
      case "offline":
        return { ok: false, reason: "unreachable", tried: code.addresses };
      case "host_old":
      case "client_old":
        return { ok: false, reason: e.failure };
      // A wrong certificate means something else answered the code's address.
      default:
        return { ok: false, reason: "rejected" };
    }
  }
}

async function pair(
  code: PeerCode,
  o: { thisName: string; replaceId?: string; cipher: TokenCipher; now: number },
): Promise<string> {
  const base = {
    port: code.port,
    fingerprint: code.fingerprint,
    lastGood: null,
  };
  const paired = await new PeerClient({
    ...base,
    addresses: code.addresses,
    token: null,
  }).pair(code.secret, o.thisName);
  const client = new PeerClient({
    ...base,
    addresses: code.addresses,
    token: paired.token,
    lastGood: paired.address,
  });
  const hello = await client.hello();
  const list = WorkspacesList.safeParse(
    await client.call("workspaces_list", null, undefined),
  );
  if (!list.success) throw new PeerError("bad_response");
  // A zone ID names an interface of the host, which means nothing here.
  const fromHost = (hello.addresses ?? []).filter((a) => !a.includes("%"));

  const existing =
    (o.replaceId
      ? loadConfig().peers.items.find((i) => i.id === o.replaceId)
      : null) ?? findPeerByFingerprint(code.fingerprint);
  const id = existing?.id ?? randomUUID();
  upsertPeer({
    id,
    name: existing?.name ?? code.name,
    addresses: fromHost.length > 0 ? fromHost : code.addresses,
    port: hello.port ?? code.port,
    fingerprint: code.fingerprint,
    lastGoodAddress: hello.address,
    token: o.cipher.seal(paired.token),
    workspaces: list.data.workspaces
      .filter((w) => w.id !== ALL_WORKSPACES)
      .map((w) => ({
        id: w.id,
        name: w.label,
        ...(w.emoji ? { emoji: w.emoji } : {}),
      })),
    lastConnectedAt: Math.floor(o.now / 1000),
    collapsed: existing?.collapsed ?? false,
  });
  return id;
}

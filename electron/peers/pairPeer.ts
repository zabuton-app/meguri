// Pairing with a host from the text it shows (see shared/peerCode.ts).
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type {
  PeerAddResult,
  PeerCodeInspection,
} from "../../shared/ipc/schema.js";
import { decodePeerCode, type PeerCode } from "../../shared/peerCode.js";
import {
  isPeerPort,
  loadConfig,
  MAX_PEER_ENTRIES,
  peerAddresses,
  peerCollection,
  peerEntries,
  peerWorkspace,
  type PeerRecord,
} from "../core/appConfig.js";
import { scopedLog } from "../core/logger.js";
import { PeerClient, PeerError } from "./client.js";
import { findPeerByFingerprint, patchPeer, upsertPeer } from "./config.js";
import type { TokenCipher } from "./tokenCipher.js";

const log = scopedLog("peers");
/** A list of which only the first MAX_PEER_ENTRIES are read: a host that
 *  lists more than this PC keeps is cut short rather than refused. */
const firstEntries = <T extends z.ZodType>(entry: T) =>
  z.preprocess(
    (v) => (Array.isArray(v) ? v.slice(0, MAX_PEER_ENTRIES) : v),
    z.array(entry),
  );

// Only the shape here; what of it this PC keeps is peerWorkspace's to decide.
const WorkspacesList = z.object({
  workspaces: firstEntries(
    z.object({
      id: z.string(),
      label: z.string(),
      emoji: z.string().optional(),
    }),
  ),
  collections: firstEntries(
    z.object({
      id: z.string(),
      name: z.string(),
      emoji: z.string().optional(),
      locked: z.boolean(),
      items: z.array(z.unknown()),
    }),
  )
    // A host from before collections sends none.
    .default([]),
});

/** What a host says about itself: the fields of a PeerRecord it decides. */
export async function readHost(client: PeerClient): Promise<{
  address: string;
  port: number | undefined;
  /** Empty when the host named none usable. */
  addresses: string[];
  workspaces: PeerRecord["workspaces"];
  collections: PeerRecord["collections"];
}> {
  const hello = await client.hello();
  const list = WorkspacesList.safeParse(
    await client.call("workspaces_list", null, undefined),
  );
  if (!list.success) throw new PeerError("bad_response");
  return {
    address: hello.address,
    port: isPeerPort(hello.port) ? hello.port : undefined,
    addresses: peerAddresses(hello.addresses ?? []),
    // The all-workspaces view ("__all__") is no workspace and fails the ID check.
    workspaces: peerEntries(
      list.data.workspaces.flatMap(
        (w) => peerWorkspace(w.id, w.label, w.emoji) ?? [],
      ),
    ),
    collections: peerEntries(
      list.data.collections.flatMap(
        (c) =>
          peerCollection(c.id, c.name, c.emoji, c.locked, c.items.length) ?? [],
      ),
    ),
  };
}

export function inspectPeerCode(text: string, now: number): PeerCodeInspection {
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
}): Promise<PeerAddResult> {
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
      case "timeout":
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
  // The host holds a device for this PC from here on, and the code is spent:
  // the pairing is stored before anything else can fail.
  const existing =
    (o.replaceId
      ? loadConfig().peers.items.find((i) => i.id === o.replaceId)
      : null) ?? findPeerByFingerprint(code.fingerprint);
  const id = existing?.id ?? randomUUID();
  const addresses = peerAddresses(code.addresses);
  upsertPeer({
    id,
    name: existing?.name ?? code.name,
    addresses,
    port: code.port,
    fingerprint: code.fingerprint,
    lastGoodAddress: paired.address,
    token: o.cipher.seal(paired.token),
    // Kept on a re-pairing until the host says otherwise.
    workspaces: existing?.workspaces ?? [],
    collections: existing?.collections ?? [],
    lastConnectedAt: Math.floor(o.now / 1000),
    collapsed: existing?.collapsed ?? false,
  });

  try {
    const host = await readHost(
      new PeerClient({
        ...base,
        addresses: code.addresses,
        token: paired.token,
        lastGood: paired.address,
      }),
    );
    patchPeer(id, {
      addresses: host.addresses.length > 0 ? host.addresses : addresses,
      port: host.port ?? code.port,
      lastGoodAddress: host.address,
      workspaces: host.workspaces,
      collections: host.collections,
    });
  } catch (e) {
    // The check that follows a pairing tries again.
    log.warn("paired, but the host's details could not be read", e);
  }
  return id;
}

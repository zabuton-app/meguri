// The text a PC shows to pair another Meguri with it: where to connect and
// the one-time secret, so the other side needs no QR code.
import { z } from "zod";

const PREFIX = "meguri-pair:";

/** The longest PC name a code carries; longer host names are cut to it. */
export const PEER_NAME_MAX = 64;

const PeerCodeSchema = z.object({
  v: z.literal(1),
  name: z.string().min(1).max(PEER_NAME_MAX),
  addresses: z.array(z.string().min(1)).min(1).max(16),
  port: z.number().int().min(1024).max(65535),
  secret: z.string().min(1),
  fingerprint: z.string().min(1),
  /** Milliseconds, as PairingCodes.start() returns it. */
  expiresAt: z.number(),
});
export type PeerCode = z.infer<typeof PeerCodeSchema>;

export function encodePeerCode(c: PeerCode): string {
  const bytes = new TextEncoder().encode(JSON.stringify(c));
  const binary = Array.from(bytes, (b) => String.fromCharCode(b)).join("");
  return (
    PREFIX +
    btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
  );
}

export function decodePeerCode(
  text: string,
): { ok: true; code: PeerCode } | { ok: false; reason: "format" | "version" } {
  // Pasted from chat or a mail, so it may be wrapped or end a sentence.
  const clean = text.replace(/\s+/g, "").replace(/[.,]+$/, "");
  if (!clean.startsWith(PREFIX)) return { ok: false, reason: "format" };
  let json: unknown;
  try {
    const b64 = clean
      .slice(PREFIX.length)
      .replace(/-/g, "+")
      .replace(/_/g, "/");
    const binary = atob(b64);
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return { ok: false, reason: "format" };
  }
  if (typeof json === "object" && json !== null && "v" in json && json.v !== 1)
    return { ok: false, reason: "version" };
  const parsed = PeerCodeSchema.safeParse(json);
  return parsed.success
    ? { ok: true, code: parsed.data }
    : { ok: false, reason: "format" };
}

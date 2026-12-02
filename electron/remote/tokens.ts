import crypto from "node:crypto";
import type { RemoteDevice } from "../core/appConfig.js";

/** A device token: 256 random bits. Only its hash is stored. */
export function newToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/** Compares hashes in constant time so a request cannot probe the stored ones. */
export function findDevice(
  devices: RemoteDevice[],
  token: string,
): RemoteDevice | null {
  const wanted = Buffer.from(hashToken(token));
  for (const device of devices) {
    const stored = Buffer.from(device.tokenHash);
    if (
      stored.length === wanted.length &&
      crypto.timingSafeEqual(stored, wanted)
    ) {
      return device;
    }
  }
  return null;
}

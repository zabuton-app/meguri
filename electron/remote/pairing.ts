import crypto from "node:crypto";

const TTL_MS = 5 * 60 * 1000;
const MAX_FAILURES = 10;

/**
 * The one-time secret in the pairing QR code. Only one is live at a time; it
 * is dropped when redeemed, after ten wrong guesses, or when it expires.
 */
export class PairingCodes {
  private current: {
    secret: string;
    expiresAt: number;
    failures: number;
  } | null = null;

  constructor(private readonly now: () => number = Date.now) {}

  start(): { secret: string; expiresAt: number } {
    const secret = crypto.randomBytes(16).toString("base64url");
    const expiresAt = this.now() + TTL_MS;
    this.current = { secret, expiresAt, failures: 0 };
    return { secret, expiresAt };
  }

  redeem(secret: string): boolean {
    const cur = this.current;
    if (!cur) return false;
    if (this.now() > cur.expiresAt) {
      this.current = null;
      return false;
    }
    const given = Buffer.from(secret);
    const want = Buffer.from(cur.secret);
    if (given.length === want.length && crypto.timingSafeEqual(given, want)) {
      this.current = null;
      return true;
    }
    if (++cur.failures >= MAX_FAILURES) this.current = null;
    return false;
  }

  clear(): void {
    this.current = null;
  }
}

// Seals a peer's token for config storage: with the OS keychain through
// Electron's safeStorage when that is real encryption, plain otherwise.
import type { PeerRecord } from "../core/appConfig.js";

type Safe = Pick<
  Electron.SafeStorage,
  "isEncryptionAvailable" | "encryptString" | "decryptString"
> & { getSelectedStorageBackend?: () => string };

export interface TokenCipher {
  /** Whether seal() really encrypts; false means tokens are stored as plain text. */
  encrypted(): boolean;
  seal(token: string): PeerRecord["token"];
  /** The token, or null when a sealed one can no longer be decrypted. */
  open(t: PeerRecord["token"]): string | null;
}

export function electronTokenCipher(
  safe: Safe,
  platform: string = process.platform,
): TokenCipher {
  // On Linux without a keyring safeStorage still "works" but with a fixed
  // key, which protects nothing.
  const encrypted = (): boolean =>
    safe.isEncryptionAvailable() &&
    !(
      platform === "linux" &&
      safe.getSelectedStorageBackend?.() === "basic_text"
    );
  return {
    encrypted,
    seal(token) {
      if (!encrypted()) return { scheme: "plain", value: token };
      return {
        scheme: "safe",
        value: safe.encryptString(token).toString("base64"),
      };
    },
    open(t) {
      if (t.scheme === "plain") return t.value;
      try {
        return safe.decryptString(Buffer.from(t.value, "base64"));
      } catch {
        return null;
      }
    },
  };
}

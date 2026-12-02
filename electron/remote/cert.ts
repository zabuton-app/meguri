import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import selfsigned from "selfsigned";

export interface HostCert {
  key: string;
  cert: string;
  fingerprint: string;
}

const KEY_FILE = "remote-key.pem";
const CERT_FILE = "remote-cert.pem";

function describe(key: string, cert: string): HostCert {
  return {
    key,
    cert,
    fingerprint: new crypto.X509Certificate(cert).fingerprint256,
  };
}

/**
 * The host's self-signed certificate, created on first use and kept so the
 * fingerprint a phone pinned at pairing stays valid across restarts.
 */
export async function loadOrCreateCert(dir: string): Promise<HostCert> {
  const keyPath = path.join(dir, KEY_FILE);
  const certPath = path.join(dir, CERT_FILE);
  try {
    const [key, cert] = await Promise.all([
      fs.readFile(keyPath, "utf8"),
      fs.readFile(certPath, "utf8"),
    ]);
    return describe(key, cert);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  const notBeforeDate = new Date();
  const notAfterDate = new Date(notBeforeDate.getTime() + 3650 * 86_400_000);
  const pems = await selfsigned.generate(
    [{ name: "commonName", value: "Meguri" }],
    {
      keySize: 2048,
      algorithm: "sha256",
      notBeforeDate,
      notAfterDate,
    },
  );
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(keyPath, pems.private, { mode: 0o600 });
  await fs.writeFile(certPath, pems.cert);
  return describe(pems.private, pems.cert);
}

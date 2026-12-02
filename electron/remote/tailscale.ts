import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

export type TailscaleReason =
  "not-found" | "not-connected" | "https-disabled" | "not-permitted" | "error";

type Failure = { ok: false; reason: TailscaleReason; message: string };

/** Rejects with an error carrying `code` and `stderr`, like execFile. */
export type Exec = (
  file: string,
  args: string[],
) => Promise<{ stdout: string; stderr: string }>;

const execFileAsync = promisify(execFile);

/** No shell: the arguments reach the CLI untouched. */
export const execTailscale: Exec = (file, args) =>
  execFileAsync(file, args, {
    encoding: "utf8",
    windowsHide: true,
    // A hung tailscaled would otherwise hold the refresh, and the server's
    // apply queue behind it, forever. `cert` can wait on the ACME issuer.
    timeout: 60_000,
  });

const DNS_NAME =
  /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

export async function findTailscale(opts: {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  exists: (p: string) => Promise<boolean>;
}): Promise<string | null> {
  const { platform, env, exists } = opts;
  // Use the target platform's path rules so the lookup is testable anywhere.
  const p = platform === "win32" ? path.win32 : path.posix;
  const exe = platform === "win32" ? "tailscale.exe" : "tailscale";
  // Windows environment variable names are case-insensitive.
  const pathVar = env.PATH ?? env.Path ?? "";
  // Absolute entries only: a relative one would resolve against wherever
  // the app happens to run.
  const candidates = pathVar
    .split(p.delimiter)
    .filter((dir) => p.isAbsolute(dir))
    .map((dir) => p.join(dir, exe));
  if (platform === "linux") {
    candidates.push("/usr/bin/tailscale", "/usr/local/bin/tailscale");
  } else if (platform === "darwin") {
    // A GUI launch has a short PATH: the app bundle, then Homebrew's and the
    // standalone app's "Install CLI" locations.
    candidates.push(
      "/Applications/Tailscale.app/Contents/MacOS/Tailscale",
      "/opt/homebrew/bin/tailscale",
      "/usr/local/bin/tailscale",
    );
  } else if (platform === "win32" && env.ProgramFiles) {
    candidates.push(p.join(env.ProgramFiles, "Tailscale", "tailscale.exe"));
  }
  for (const c of candidates) {
    if (await exists(c)) return c;
  }
  return null;
}

function failure(err: unknown): Failure {
  const e = err as { code?: unknown; stderr?: unknown; message?: unknown };
  if (e.code === "ENOENT") {
    return { ok: false, reason: "not-found", message: "Tailscale not found" };
  }
  const stderr = typeof e.stderr === "string" ? e.stderr : "";
  const first = stderr
    .split("\n")
    .find((l) => l.trim())
    ?.trim();
  const message = first ?? (typeof e.message === "string" ? e.message : "");
  if (/access denied|must be root/i.test(stderr)) {
    return { ok: false, reason: "not-permitted", message };
  }
  if (/failed to connect to local tailscaled/i.test(stderr)) {
    return { ok: false, reason: "not-connected", message };
  }
  return { ok: false, reason: "error", message };
}

export async function tailscaleName(
  exec: Exec,
  cli: string,
): Promise<{ ok: true; name: string } | Failure> {
  let out: string;
  try {
    // Without peers: a large tailnet's would overflow execFile's output limit.
    out = (await exec(cli, ["status", "--json", "--peers=false"])).stdout;
  } catch (err) {
    return failure(err);
  }
  let status: {
    BackendState?: unknown;
    Self?: { DNSName?: unknown };
    CertDomains?: unknown;
  };
  try {
    status = JSON.parse(out) as typeof status;
  } catch {
    return {
      ok: false,
      reason: "error",
      message: "Could not read tailscale status",
    };
  }
  if (status.BackendState !== "Running") {
    return {
      ok: false,
      reason: "not-connected",
      message: "Tailscale is not connected",
    };
  }
  const dns = status.Self?.DNSName;
  const name =
    typeof dns === "string" ? dns.replace(/\.$/, "").toLowerCase() : "";
  const domains = Array.isArray(status.CertDomains)
    ? status.CertDomains.map((d) => String(d).replace(/\.$/, "").toLowerCase())
    : [];
  // It goes into the CLI's arguments and into the links, so only a plain
  // DNS name: no leading dash, no "/", "@" or ":".
  if (name && !DNS_NAME.test(name)) {
    return {
      ok: false,
      reason: "error",
      message: "Tailscale reported an unexpected machine name",
    };
  }
  if (!name || !domains.includes(name)) {
    return {
      ok: false,
      reason: "https-disabled",
      message: "HTTPS certificates are not enabled for this tailnet",
    };
  }
  return { ok: true, name };
}

export async function fetchTailscaleCert(
  exec: Exec,
  cli: string,
  name: string,
  certFile: string,
  keyFile: string,
): Promise<{ ok: true } | Failure> {
  try {
    await exec(cli, [
      "cert",
      "--cert-file",
      certFile,
      "--key-file",
      keyFile,
      name,
    ]);
    return { ok: true };
  } catch (err) {
    return failure(err);
  }
}

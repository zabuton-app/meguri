// Version numbers, compared the same way by the update check (main) and the
// tours (renderer).

/** Strip a leading "v"/"V" and trim. "v0.2.0" → "0.2.0". */
export function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, "");
}

/**
 * Compare two stable semver-ish versions (X.Y.Z, missing parts treated as 0).
 * Any pre-release suffix on either side is ignored — we only deal with stable
 * releases here. Returns >0 if `a` is newer, <0 if older, 0 if equal.
 *
 * Assumes release tags follow numeric dotted semver (the project's convention).
 * Non-numeric components are coerced to 0, so an off-convention tag (e.g.
 * "2024.06" or "latest") may compare in a surprising way — acceptable given we
 * control the release tags.
 */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string): number[] =>
    normalizeVersion(v)
      .split("-")[0] // drop pre-release tag, if any
      .split(".")
      .map((n) => Number.parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

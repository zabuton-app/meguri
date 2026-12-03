// Groups photos whose perceptual hashes (perceptualHash.ts) are within a small
// Hamming distance (#695). Comparing every pair is O(n²), so the hash is split
// into four 16-bit bands and only photos that share a band are compared: two
// hashes this close almost always agree on one of them. Groups are the
// connected pieces, so a chain of small edits stays one group.

/** Hashes at most this many bits apart are of photos that look the same. */
export const SIMILAR_MAX_DISTANCE = 6;

const BANDS = 4;
const BAND_HEX = 16 / BANDS;

/** The number of bits two 16-hex-digit hashes differ in. */
export function hammingDistance(a: string, b: string): number {
  let bits = 0;
  // Two 32-bit halves: a 64-bit number would lose bits as a double.
  for (let at = 0; at < 16; at += 8) {
    let x =
      (parseInt(a.slice(at, at + 8), 16) ^
        parseInt(b.slice(at, at + 8), 16)) >>>
      0;
    while (x) {
      x &= x - 1;
      bits++;
    }
  }
  return bits;
}

/**
 * The groups of `hashes` (indices into it) whose members are each within
 * SIMILAR_MAX_DISTANCE of another member. Photos with no similar one are
 * left out. Equal hashes are compared once, whatever their number.
 */
export function groupSimilarHashes(hashes: readonly string[]): number[][] {
  // The photos of each distinct hash: a run of copies with one hash costs one
  // comparison, not one per pair of copies.
  const byHash = new Map<string, number[]>();
  hashes.forEach((hash, i) => {
    const list = byHash.get(hash);
    if (list) list.push(i);
    else byHash.set(hash, [i]);
  });
  const distinct = [...byHash.keys()];

  const parent = distinct.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };

  for (let band = 0; band < BANDS; band++) {
    const buckets = new Map<string, number[]>();
    distinct.forEach((hash, i) => {
      const key = hash.slice(band * BAND_HEX, (band + 1) * BAND_HEX);
      const bucket = buckets.get(key);
      if (bucket) bucket.push(i);
      else buckets.set(key, [i]);
    });
    for (const bucket of buckets.values()) {
      for (let x = 0; x < bucket.length; x++) {
        for (let y = x + 1; y < bucket.length; y++) {
          const a = find(bucket[x]);
          const b = find(bucket[y]);
          if (a === b) continue;
          if (
            hammingDistance(distinct[bucket[x]], distinct[bucket[y]]) <=
            SIMILAR_MAX_DISTANCE
          ) {
            parent[a] = b;
          }
        }
      }
    }
  }

  const groups = new Map<number, number[]>();
  distinct.forEach((hash, i) => {
    const root = find(i);
    const members = byHash.get(hash)!;
    const group = groups.get(root);
    if (group) group.push(...members);
    else groups.set(root, [...members]);
  });
  return [...groups.values()].filter((group) => group.length > 1);
}

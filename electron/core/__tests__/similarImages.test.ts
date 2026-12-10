// Grouping photos by perceptual hash (#695): the distance, the banded
// grouping, and the similar-images list across workspaces.
import { describe, expect, it } from "vitest";
import type { Core } from "../index.js";
import type { DB } from "../db.js";
import {
  listSimilarImagesWorkspaces,
  type CoreTarget,
} from "../crossWorkspace.js";
import { addManualTag } from "../tags.js";
import {
  groupSimilarHashes,
  hammingDistance,
  SIMILAR_MAX_DISTANCE,
} from "../similarImages.js";
import { insertFile, newDb, newSharedDbs } from "./helpers.js";

/** `base` with the given bits (0 = most significant) flipped. */
function flip(base: string, ...bits: number[]): string {
  let n = BigInt(`0x${base}`);
  for (const bit of bits) n ^= 1n << BigInt(63 - bit);
  return n.toString(16).padStart(16, "0");
}

const BASE = "0123456789abcdef";

describe("hammingDistance", () => {
  it("counts the bits two hashes differ in", () => {
    expect(hammingDistance(BASE, BASE)).toBe(0);
    expect(hammingDistance(BASE, flip(BASE, 0))).toBe(1);
    expect(hammingDistance(BASE, flip(BASE, 0, 31, 32, 63))).toBe(4);
    expect(hammingDistance("0000000000000000", "ffffffffffffffff")).toBe(64);
  });
});

describe("groupSimilarHashes", () => {
  const sorted = (groups: number[][]) =>
    groups.map((g) => [...g].sort((a, b) => a - b));

  it("groups hashes within the threshold and leaves the rest out", () => {
    const groups = groupSimilarHashes([
      BASE,
      flip(BASE, 1, 2, 3, 4, 5, 6),
      "ffffffffffffffff",
      flip(BASE, 0, 1, 2, 3, 4, 5, 6),
    ]);
    // Index 3 is 7 bits from index 0, but 1 from index 1.
    expect(sorted(groups)).toEqual([[0, 1, 3]]);
  });

  it("does not group hashes just past the threshold", () => {
    // All in the first band, so the other three make the two candidates.
    const far = flip(
      BASE,
      ...Array.from({ length: SIMILAR_MAX_DISTANCE + 1 }, (_, i) => i),
    );
    expect(hammingDistance(BASE, far)).toBe(SIMILAR_MAX_DISTANCE + 1);
    expect(groupSimilarHashes([BASE, far])).toEqual([]);
  });

  it("finds a pair whose differences fall in three of the four bands", () => {
    // Bits 0, 16 and 32 are in bands 0, 1 and 2; band 3 still matches.
    expect(sorted(groupSimilarHashes([BASE, flip(BASE, 0, 16, 32)]))).toEqual([
      [0, 1],
    ]);
  });

  it("groups equal hashes", () => {
    expect(
      sorted(groupSimilarHashes([BASE, "ffffffffffffffff", BASE])),
    ).toEqual([[0, 2]]);
  });
});

function coreTarget(id: string, db: DB): CoreTarget {
  return { id, core: { db } as Core };
}

/** A photo row with its perceptual hash. */
function photo(
  db: DB,
  rootId: number,
  relPath: string,
  phash: string | null,
  seed: { contentHash?: string; size?: number; kind?: "image" | "video" } = {},
): number {
  const id = insertFile(db, rootId, {
    relPath,
    kind: seed.kind ?? "image",
    contentHash: seed.contentHash ?? relPath,
    size: seed.size ?? 100,
  });
  db.prepare("UPDATE files SET phash = ? WHERE id = ?").run(phash, id);
  return id;
}

describe("listSimilarImagesWorkspaces", () => {
  it("lists groups of similar photos, the largest first", () => {
    const { db, rootId } = newDb();
    const other = "fedcba9876543210";
    photo(db, rootId, "b.jpg", flip(BASE, 3));
    photo(db, rootId, "a.png", BASE);
    photo(db, rootId, "x.png", other);
    photo(db, rootId, "y.jpg", flip(other, 9));
    photo(db, rootId, "z.webp", flip(other, 20));
    photo(db, rootId, "alone.png", "ffffffffffffffff");

    const res = listSimilarImagesWorkspaces([coreTarget("ws1", db)]);
    expect(res.groups.map((g) => g.files.map((f) => f.relPath))).toEqual([
      ["x.png", "y.jpg", "z.webp"],
      ["a.png", "b.jpg"],
    ]);
    expect(res.fileCount).toBe(5);
    expect(res.truncated).toBe(false);
    expect(res.groups[0].files[0].workspaceId).toBe("ws1");
    db.close();
  });

  it("leaves out photos without a hash, videos and removed files", () => {
    const { db, rootId } = newDb();
    photo(db, rootId, "a.png", BASE);
    photo(db, rootId, "unhashed.png", null);
    photo(db, rootId, "failed.png", "");
    photo(db, rootId, "clip.mp4", BASE, { kind: "video" });
    const gone = photo(db, rootId, "gone.png", BASE);
    db.prepare("UPDATE files SET deleted_at = 1 WHERE id = ?").run(gone);

    expect(listSimilarImagesWorkspaces([coreTarget("ws1", db)]).groups).toEqual(
      [],
    );
    db.close();
  });

  it("leaves out a group of exact copies, which the duplicates view lists", () => {
    const { db, rootId } = newDb();
    photo(db, rootId, "a.png", BASE, { contentHash: "h", size: 10 });
    photo(db, rootId, "copy/a.png", BASE, { contentHash: "h", size: 10 });
    // An edit of it joins them, and the group is listed whole.
    photo(db, rootId, "c.png", flip(BASE, 0), { contentHash: "x", size: 10 });
    photo(db, rootId, "d.png", "fedcba9876543210", {
      contentHash: "k",
      size: 5,
    });
    photo(db, rootId, "copy/d.png", "fedcba9876543210", {
      contentHash: "k",
      size: 5,
    });

    const res = listSimilarImagesWorkspaces([coreTarget("ws1", db)]);
    expect(res.groups.map((g) => g.files.map((f) => f.relPath))).toEqual([
      ["a.png", "c.png", "copy/a.png"],
    ]);
    db.close();
  });

  it("groups similar photos across workspaces, with their tags", () => {
    const { dbs, cleanup } = newSharedDbs(2);
    try {
      const a = photo(dbs[0].db, dbs[0].rootId, "a.png", BASE);
      photo(dbs[1].db, dbs[1].rootId, "b.jpg", flip(BASE, 7));
      addManualTag(dbs[0].db, a, "beach");

      const res = listSimilarImagesWorkspaces([
        coreTarget("ws0", dbs[0].db),
        coreTarget("ws1", dbs[1].db),
      ]);
      expect(res.groups).toHaveLength(1);
      const files = res.groups[0].files;
      expect(files.map((f) => [f.workspaceId, f.relPath])).toEqual([
        ["ws0", "a.png"],
        ["ws1", "b.jpg"],
      ]);
      expect(files[0].tags?.map((t) => t.name)).toEqual(["beach"]);
    } finally {
      cleanup();
    }
  });
});

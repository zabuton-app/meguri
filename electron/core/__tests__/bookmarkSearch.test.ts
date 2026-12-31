// `has:bookmark` in the search box: files with at least one scene bookmark.
import { describe, expect, it } from "vitest";
import type { DB } from "../db.js";
import {
  addBookmark,
  removeBookmark,
  searchFiles,
  setRating,
} from "../queries.js";
import { syncFts } from "../tags.js";
import { insertFile, newDb } from "./helpers.js";

function names(db: DB, q: string): string[] {
  return searchFiles(db, { q })
    .items.map((f) => f.relPath)
    .sort();
}

function library() {
  const { db, rootId } = newDb();
  const add = (relPath: string) => {
    const id = insertFile(db, rootId, { relPath, contentHash: relPath });
    syncFts(db, id);
    return id;
  };
  const a = add("a.mp4");
  const b = add("b.mp4");
  const c = add("c.mp4");
  return { db, a, b, c };
}

describe("has:bookmark search", () => {
  it("finds each file with a bookmark once, and excludes it with a leading -", () => {
    const { db, a, b } = library();
    expect(names(db, "has:bookmark")).toEqual([]);
    addBookmark(db, a, 10);
    addBookmark(db, a, 30);
    addBookmark(db, b, 0);
    expect(names(db, "has:bookmark")).toEqual(["a.mp4", "b.mp4"]);
    expect(names(db, "HAS:BOOKMARK")).toEqual(["a.mp4", "b.mp4"]);
    expect(names(db, "-has:bookmark")).toEqual(["c.mp4"]);
  });

  it("combines with other conditions", () => {
    const { db, a, b, c } = library();
    addBookmark(db, a, 10);
    addBookmark(db, b, 10);
    setRating(db, a, 5);
    setRating(db, b, 2);
    setRating(db, c, 4);
    expect(names(db, "has:bookmark rating:>=4")).toEqual(["a.mp4"]);
    expect(names(db, "-has:bookmark rating:>=4")).toEqual(["c.mp4"]);
  });

  it("leaves out a file once its last bookmark is removed", () => {
    const { db, a } = library();
    const first = addBookmark(db, a, 10)!;
    const second = addBookmark(db, a, 30)!;
    removeBookmark(db, a, first.id);
    expect(names(db, "has:bookmark")).toEqual(["a.mp4"]);
    removeBookmark(db, a, second.id);
    expect(names(db, "has:bookmark")).toEqual([]);
    expect(names(db, "-has:bookmark")).toEqual(["a.mp4", "b.mp4", "c.mp4"]);
  });
});

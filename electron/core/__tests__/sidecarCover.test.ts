import { describe, expect, it } from "vitest";
import path from "node:path";
import type { Discovered } from "../scan.js";
import { sidecarCovers } from "../sidecarCover.js";

/** Discovered files, by root-relative paths with `/`. */
function found(...relPaths: string[]): Discovered[] {
  return relPaths.map((p, i) => {
    const relPath = p.split("/").join(path.sep);
    const ext = path.extname(p).slice(1).toLowerCase();
    return {
      absPath: path.join("/root", relPath),
      relPath,
      ext,
      kind: ["mp3", "flac"].includes(ext) ? "audio" : "image",
      size: 1,
      mtime: 1,
      btime: null,
      inode: i,
    };
  });
}

const coverOf = (files: Discovered[], audio: string) =>
  sidecarCovers(files)(audio.split("/").join(path.sep))
    ?.relPath.split(path.sep)
    .join("/") ?? null;

describe("sidecarCovers (#962)", () => {
  it("takes the image with the same name first, ignoring case", () => {
    const files = found("a/Track.mp3", "a/TRACK.png", "a/cover.jpg");
    expect(coverOf(files, "a/Track.mp3")).toBe("a/TRACK.png");
  });

  it("then cover, folder and front, in that order", () => {
    expect(
      coverOf(found("a.mp3", "front.jpg", "Folder.jpg", "COVER.png"), "a.mp3"),
    ).toBe("COVER.png");
    expect(coverOf(found("a.mp3", "front.jpg", "Folder.jpg"), "a.mp3")).toBe(
      "Folder.jpg",
    );
    expect(coverOf(found("a.mp3", "front.jpg"), "a.mp3")).toBe("front.jpg");
  });

  it("prefers jpg, jpeg, png and webp, then the rest alphabetically", () => {
    const pick = (...images: string[]) =>
      coverOf(found("a.mp3", ...images), "a.mp3");
    expect(pick("cover.webp", "cover.png", "cover.JPEG", "cover.jpg")).toBe(
      "cover.jpg",
    );
    expect(pick("cover.webp", "cover.png", "cover.JPEG")).toBe("cover.JPEG");
    expect(pick("cover.gif", "cover.webp", "cover.png")).toBe("cover.png");
    expect(pick("cover.gif", "cover.bmp", "cover.avif")).toBe("cover.avif");
  });

  it("looks only in the audio file's own folder", () => {
    const files = found("album/a.mp3", "cover.jpg", "album/disc/cover.jpg");
    expect(coverOf(files, "album/a.mp3")).toBeNull();
  });

  it("takes only images, not a name that merely matches", () => {
    expect(coverOf(found("a.mp3", "a.flac", "cover.flac"), "a.mp3")).toBeNull();
    // A longer name is not the same name.
    expect(coverOf(found("a.mp3", "cover.front.jpg"), "a.mp3")).toBeNull();
  });
});

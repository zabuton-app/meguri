// Regression tests for frame export (media.ts): real ffmpeg extraction into
// PNG/JPEG files, format selection, and failure behaviour on broken input.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FFMPEG, FFPROBE } from "../ffmpeg-paths.js";
import {
  coverArtStreamIndex,
  exportFrame,
  extractMeta,
  generateThumb,
} from "../media.js";
import type { Kind } from "../types.js";
import { dashManifest } from "./helpers.js";

/** "width,height" of the first stream, as ffprobe reports it. */
function sizeOf(file: string): string {
  return execFileSync(
    FFPROBE,
    [
      "-v",
      "error",
      "-show_entries",
      "stream=width,height",
      "-of",
      "csv=p=0",
      file,
    ],
    { encoding: "utf8" },
  ).trim();
}

let dir: string;
let video: string;
let broken: string;
let audio: string;
let audioWithArt: string;
let audioWithVideoAndArt: string;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-media-"));
  video = path.join(dir, "src.mp4");
  execFileSync(FFMPEG, [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc=size=64x48:rate=10:duration=1",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    video,
  ]);
  broken = path.join(dir, "broken.mp4");
  fs.writeFileSync(broken, "NOT A REAL MP4");

  // A plain 1-second tone.
  audio = path.join(dir, "tone.mp3");
  execFileSync(FFMPEG, [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=1",
    "-c:a",
    "libmp3lame",
    audio,
  ]);

  // The same tone with embedded cover art: ffprobe reports a *video* stream for
  // the jacket, so reading the video stream would misattribute the artwork's
  // 64x48 dimensions and mjpeg codec to the track itself.
  audioWithArt = path.join(dir, "tone-art.mp3");
  execFileSync(FFMPEG, [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=1",
    "-f",
    "lavfi",
    "-i",
    "color=c=red:size=64x48:duration=1:rate=1",
    "-map",
    "0:a",
    "-map",
    "1:v",
    "-c:a",
    "libmp3lame",
    "-c:v",
    "mjpeg",
    "-frames:v",
    "1",
    "-id3v2_version",
    "3",
    "-metadata:s:v",
    "title=Album cover",
    "-metadata:s:v",
    "comment=Cover (front)",
    audioWithArt,
  ]);

  // A file holding BOTH a real (moving) video stream and an attached picture.
  // Mapping "the first video stream" here picks the 96x48 movie rather than the
  // 32x32 jacket, so the cover stream must be selected by its absolute index.
  const avOnly = path.join(dir, "av.m4a");
  execFileSync(FFMPEG, [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=1",
    "-f",
    "lavfi",
    "-i",
    "testsrc=size=96x48:rate=10:duration=1",
    "-map",
    "0:a",
    "-map",
    "1:v",
    "-c:a",
    "aac",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    avOnly,
  ]);
  const coverJpg = path.join(dir, "cover.jpg");
  execFileSync(FFMPEG, [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=c=blue:size=32x32:duration=1:rate=1",
    "-frames:v",
    "1",
    coverJpg,
  ]);
  audioWithVideoAndArt = path.join(dir, "av-art.m4a");
  execFileSync(FFMPEG, [
    "-v",
    "error",
    "-i",
    avOnly,
    "-i",
    coverJpg,
    "-map",
    "0",
    "-map",
    "1:v",
    "-c",
    "copy",
    "-disposition:v:1",
    "attached_pic",
    audioWithVideoAndArt,
  ]);
});

afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("exportFrame", () => {
  it("writes a PNG frame at the requested offset", async () => {
    const dest = path.join(dir, "out.png");
    await expect(exportFrame(video, dest, 0.5, "png")).resolves.toBe(true);
    const buf = fs.readFileSync(dest);
    // PNG magic bytes.
    expect([...buf.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it("writes a JPEG frame when format=jpeg", async () => {
    const dest = path.join(dir, "out.jpg");
    await expect(exportFrame(video, dest, 0, "jpeg")).resolves.toBe(true);
    const buf = fs.readFileSync(dest);
    // JPEG SOI marker.
    expect(buf[0]).toBe(0xff);
    expect(buf[1]).toBe(0xd8);
  });

  it("keeps the source resolution (no scaling)", async () => {
    const dest = path.join(dir, "size.png");
    await expect(exportFrame(video, dest, 0.2, "png")).resolves.toBe(true);
    const buf = fs.readFileSync(dest);
    // PNG IHDR: width/height are big-endian uint32 at offsets 16/20.
    expect(buf.readUInt32BE(16)).toBe(64);
    expect(buf.readUInt32BE(20)).toBe(48);
  });

  it("refuses non-finite or negative offsets without invoking ffmpeg", async () => {
    const dest = path.join(dir, "invalid-offset.png");
    await expect(exportFrame(video, dest, NaN, "png")).resolves.toBe(false);
    await expect(exportFrame(video, dest, Infinity, "png")).resolves.toBe(
      false,
    );
    await expect(exportFrame(video, dest, -1, "png")).resolves.toBe(false);
    expect(fs.existsSync(dest)).toBe(false);
  });

  it("returns false for a broken input instead of throwing", async () => {
    const dest = path.join(dir, "never.png");
    await expect(exportFrame(broken, dest, 0, "png")).resolves.toBe(false);
    expect(fs.existsSync(dest)).toBe(false);
  });

  it("falls back to the keyframe-only seek for offsets past the end", async () => {
    // The hybrid post-input seek yields zero frames past EOF; the keyframe-only
    // retry (pure pre-input -ss) can still fail for the same reason, so either
    // a valid last-keyframe frame or a clean false is acceptable — but never a throw.
    const dest = path.join(dir, "past-end.png");
    const ok = await exportFrame(video, dest, 999, "png");
    if (ok) {
      const buf = fs.readFileSync(dest);
      expect([...buf.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    } else {
      expect(fs.existsSync(dest)).toBe(false);
    }
  });
});

describe("extractMeta", () => {
  it("reads duration from an audio file with no video-only fields", async () => {
    const meta = await extractMeta(audio, "audio");
    expect(meta.duration).toBeGreaterThan(0.5);
    expect(meta.duration).toBeLessThan(2);
    expect(meta.width).toBeNull();
    expect(meta.height).toBeNull();
    expect(meta.fps).toBeNull();
    expect(meta.codec).toBe("mp3");
  });

  it("ignores embedded cover art rather than reporting it as the track's own dimensions", async () => {
    const meta = await extractMeta(audioWithArt, "audio");
    // The regression this guards: reading the video stream would yield 64x48 / mjpeg.
    expect(meta.width).toBeNull();
    expect(meta.height).toBeNull();
    expect(meta.fps).toBeNull();
    expect(meta.codec).toBe("mp3");
    expect(meta.duration).toBeGreaterThan(0.5);
  });

  it("still reads the video stream for video files", async () => {
    const meta = await extractMeta(video, "video");
    expect(meta.width).toBe(64);
    expect(meta.height).toBe(48);
    expect(meta.codec).toBe("h264");
    expect(meta.fps).toBe(10);
    expect(meta.duration).toBeGreaterThan(0);
  });

  it("reports no frame rate for a still image", async () => {
    const image = path.join(dir, "still.png");
    execFileSync(FFMPEG, [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=blue:size=32x24",
      "-frames:v",
      "1",
      image,
    ]);
    const meta = await extractMeta(image, "image");
    expect(meta.width).toBe(32);
    expect(meta.height).toBe(24);
    expect(meta.codec).toBe("png");
    // ffprobe 6 and later report the image2 demuxer's default 25/1 here.
    expect(meta.fps).toBeNull();
  });

  it("keeps the frame rate of an animated GIF", async () => {
    const gif = path.join(dir, "anim.gif");
    execFileSync(FFMPEG, [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc=size=32x24:rate=5:duration=1",
      gif,
    ]);
    const meta = await extractMeta(gif, "image");
    expect(meta.codec).toBe("gif");
    expect(meta.fps).toBe(5);
  });

  it("keeps the frame rate of an animated PNG", async () => {
    const apng = path.join(dir, "anim.png");
    execFileSync(FFMPEG, [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc=size=32x24:rate=5:duration=1",
      "-f",
      "apng",
      "-plays",
      "0",
      apng,
    ]);
    const meta = await extractMeta(apng, "image");
    // No nb_frames here, unlike a GIF: the codec name is what marks it animated.
    expect(meta.codec).toBe("apng");
    expect(meta.fps).toBe(5);
  });

  it("leaves the size of a tiled HEIF unknown instead of reporting one tile", async () => {
    // 1024x512 cut into two 512x512 tiles (heif-enc --cut-tiles 512); ffmpeg
    // cannot write a grid itself, so the file is committed.
    const heic = fileURLToPath(
      new URL("./fixtures/grid-1024x512.heic", import.meta.url),
    );
    const meta = await extractMeta(heic, "image");
    expect(meta.codec).toBe("hevc");
    expect(meta.width).toBeNull();
    expect(meta.height).toBeNull();
    expect((meta.raw as { streams: unknown[] }).streams).toHaveLength(1);
  });

  it("returns empty meta for a broken file instead of throwing", async () => {
    const meta = await extractMeta(broken, "video");
    expect(meta).toEqual({
      width: null,
      height: null,
      duration: null,
      codec: null,
      fps: null,
      capturedAt: null,
      raw: null,
      exif: null,
    });
  });

  // #701: ffprobe reads no EXIF from a still image.
  const exifFixture = (name: string) =>
    fileURLToPath(new URL(`./fixtures/exif/${name}`, import.meta.url));

  it("takes a photo's capture time and camera from its EXIF", async () => {
    const meta = await extractMeta(exifFixture("dated-offset.jpg"), "image");
    expect(meta.capturedAt).toBe(Date.UTC(2019, 6, 21, 5, 35, 0) / 1000);
    expect(meta.exif?.model).toBe("Canon EOS R5");
    expect(meta.width).toBe(16);
  });

  it("records an image without EXIF as read, with nothing in it", async () => {
    const meta = await extractMeta(exifFixture("no-exif.png"), "image");
    expect(meta.exif).toEqual({});
  });

  it("reads no EXIF from a video or an audio file", async () => {
    expect((await extractMeta(video, "video")).exif).toBeNull();
    expect((await extractMeta(audio, "audio")).exif).toBeNull();
  });
});

describe("coverArtStreamIndex", () => {
  it("returns the index of an embedded cover picture", async () => {
    const meta = await extractMeta(audioWithArt, "audio");
    expect(coverArtStreamIndex(meta.raw)).toBe(1);
  });

  it("returns null for audio with no cover", async () => {
    const meta = await extractMeta(audio, "audio");
    expect(coverArtStreamIndex(meta.raw)).toBeNull();
  });

  it("returns null for a real video stream rather than treating it as artwork", async () => {
    // The regression this guards: keying on "has a video stream" instead of the
    // attached_pic disposition would make a mis-tagged file look like it has a cover.
    const meta = await extractMeta(video, "video");
    expect(coverArtStreamIndex(meta.raw)).toBeNull();
  });

  it("skips a real video stream to find the attached picture behind it", async () => {
    // Stream order is audio(0), video(1), cover(2). Returning 1 — "the first
    // video stream" — would make generateThumb encode a frame of the movie.
    const meta = await extractMeta(audioWithVideoAndArt, "audio");
    expect(coverArtStreamIndex(meta.raw)).toBe(2);
  });

  it("returns null for a failed probe (raw is null) instead of throwing", () => {
    expect(coverArtStreamIndex(null)).toBeNull();
    expect(coverArtStreamIndex(undefined)).toBeNull();
    expect(coverArtStreamIndex({})).toBeNull();
  });
});

describe("generateThumb (tiled HEIF)", () => {
  it("scales the whole grid, not one tile", async () => {
    const heic = fileURLToPath(
      new URL("./fixtures/grid-1024x512.heic", import.meta.url),
    );
    const dest = path.join(dir, "grid.webp");
    await expect(generateThumb(heic, "image", dest)).resolves.toBe(true);
    // One 512x512 tile would come out square.
    expect(sizeOf(dest)).toBe("480,240");
  });
});

describe("generateThumb (selected video frame)", () => {
  it("reports an empty seek and keeps the previous thumbnail intact", async () => {
    const dest = path.join(dir, "selected.webp");
    await expect(
      generateThumb(video, "video", dest, undefined, 0.3),
    ).resolves.toBe(true);
    const original = fs.readFileSync(dest);

    await expect(
      generateThumb(video, "video", dest, undefined, 8),
    ).resolves.toBe(false);
    expect(fs.readFileSync(dest)).toEqual(original);
  });
});

describe("generateThumb (audio cover art)", () => {
  it("extracts the embedded cover into a webp", async () => {
    const dest = path.join(dir, "cover.webp");
    const meta = await extractMeta(audioWithArt, "audio");
    const idx = coverArtStreamIndex(meta.raw);
    await expect(
      generateThumb(audioWithArt, "audio", dest, undefined, undefined, idx!),
    ).resolves.toBe(true);
    const buf = fs.readFileSync(dest);
    // RIFF....WEBP container magic.
    expect(buf.subarray(0, 4).toString("latin1")).toBe("RIFF");
    expect(buf.subarray(8, 12).toString("latin1")).toBe("WEBP");
  });

  it("encodes the jacket, not a frame of a real video stream in the same file", async () => {
    const dest = path.join(dir, "av-cover.webp");
    const meta = await extractMeta(audioWithVideoAndArt, "audio");
    const idx = coverArtStreamIndex(meta.raw);
    await expect(
      generateThumb(
        audioWithVideoAndArt,
        "audio",
        dest,
        undefined,
        undefined,
        idx!,
      ),
    ).resolves.toBe(true);
    // Lossy webp stores the dimensions as 14-bit LE fields at bytes 26/28. The
    // jacket is 32x32; encoding the movie stream instead would give 96x48.
    const buf = fs.readFileSync(dest);
    expect(buf.readUInt16LE(26) & 0x3fff).toBe(32);
    expect(buf.readUInt16LE(28) & 0x3fff).toBe(32);
  });

  it("returns false without invoking ffmpeg when no cover index is given", async () => {
    const dest = path.join(dir, "no-cover.webp");
    await expect(generateThumb(audio, "audio", dest)).resolves.toBe(false);
    expect(fs.existsSync(dest)).toBe(false);
  });
});

describe("a playlist manifest saved as a media file", () => {
  // The manifest sits in a folder of its own and names `video`, outside it.
  let manifest: string;
  beforeAll(() => {
    fs.mkdirSync(path.join(dir, "library"));
    manifest = path.join(dir, "library", "clip.mp4");
    fs.writeFileSync(manifest, dashManifest("../src.mp4"));
  });

  it("is not probed as the file it names", async () => {
    // FFmpeg left to choose reads the manifest as the file it names, so the
    // checks below fail for the restriction, not for a manifest it ignores.
    expect(sizeOf(manifest)).toContain("64,48");
    const meta = await extractMeta(manifest, "video");
    expect(meta.width).toBeNull();
    expect(meta.codec).toBeNull();
  });

  it("gets no thumbnail from the file it names", async () => {
    const dest = path.join(dir, "manifest-thumb.webp");
    await expect(generateThumb(manifest, "video", dest)).resolves.toBe(false);
    await expect(
      generateThumb(manifest, "video", dest, undefined, 0.3),
    ).resolves.toBe(false);
    expect(fs.existsSync(dest)).toBe(false);
  });

  it("exports no frame of the file it names", async () => {
    const dest = path.join(dir, "manifest-frame.png");
    await expect(exportFrame(manifest, dest, 0, "png")).resolves.toBe(false);
    expect(fs.existsSync(dest)).toBe(false);
  });
});

describe("the containers FFmpeg may open", () => {
  // One file per extension the scanner lists, so a container left out of the
  // input formats FFmpeg is limited to shows up as a file it cannot read.
  const lavfiVideo = [
    "-f",
    "lavfi",
    "-i",
    "testsrc=size=32x24:rate=5:duration=0.4",
  ];
  const lavfiAudio = ["-f", "lavfi", "-i", "sine=duration=0.4"];
  const still = [...lavfiVideo, "-frames:v", "1"];
  const cases: [string, Kind, string[]][] = [
    ["mp4", "video", [...lavfiVideo, "-c:v", "libx264"]],
    ["m4v", "video", [...lavfiVideo, "-c:v", "libx264", "-f", "mp4"]],
    ["mov", "video", [...lavfiVideo, "-c:v", "libx264"]],
    ["mkv", "video", lavfiVideo],
    ["webm", "video", [...lavfiVideo, "-c:v", "libvpx-vp9"]],
    ["avi", "video", lavfiVideo],
    ["wmv", "video", lavfiVideo],
    ["flv", "video", lavfiVideo],
    ["ts", "video", lavfiVideo],
    ["jpg", "image", still],
    ["jpeg", "image", still],
    ["png", "image", still],
    ["gif", "image", still],
    ["webp", "image", still],
    ["bmp", "image", still],
    ["tiff", "image", still],
    ["avif", "image", [...still, "-c:v", "libaom-av1"]],
    ["mp3", "audio", lavfiAudio],
    ["m4a", "audio", [...lavfiAudio, "-c:a", "aac"]],
    ["aac", "audio", lavfiAudio],
    ["flac", "audio", lavfiAudio],
    ["ogg", "audio", lavfiAudio],
    ["opus", "audio", lavfiAudio],
    ["wav", "audio", lavfiAudio],
  ];

  it.each(cases)("reads a .%s file", async (ext, kind, args) => {
    const file = path.join(dir, `container.${ext}`);
    execFileSync(FFMPEG, ["-v", "error", "-y", ...args, file]);
    const meta = await extractMeta(file, kind);
    expect(meta.codec).not.toBeNull();
  });

  it("reads an animated WebP", async () => {
    const file = path.join(dir, "container-anim.webp");
    execFileSync(FFMPEG, [
      "-v",
      "error",
      ...lavfiVideo,
      "-c:v",
      "libwebp_anim",
      "-loop",
      "0",
      file,
    ]);
    const meta = await extractMeta(file, "image");
    expect(meta.codec).not.toBeNull();
  });

  it("reads a HEIF", async () => {
    const heif = path.join(dir, "container.heif");
    fs.copyFileSync(
      fileURLToPath(new URL("./fixtures/grid-1024x512.heic", import.meta.url)),
      heif,
    );
    const meta = await extractMeta(heif, "image");
    expect(meta.codec).toBe("hevc");
  });
});

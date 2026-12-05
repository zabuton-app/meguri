// Derived tags for a video's picture (#709): the rules over the frame rate and
// the stored probe output, real files probed with the bundled ffprobe (so the
// fields the rules read are the ones it reports), and the backfill reading
// `files.fps` and `files.meta` for video rows.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { videoMetaTagsFor } from "../videoMetaTags.js";
import { videoInfo } from "../../../shared/videoInfo.js";
import { autoMetaTagsFor, backfillAutoMetaTags } from "../autoMetaTags.js";
import { FFMPEG } from "../ffmpeg-paths.js";
import { extractMeta } from "../media.js";
import { fileTags } from "../tags.js";
import type { DB } from "../db.js";
import { insertFile, newDb } from "./helpers.js";

/** Qualified names, sorted. */
const names = (tags: { namespace: string; name: string }[]) =>
  tags.map((t) => `${t.namespace}:${t.name}`).sort();

/** Probe output with one video stream. */
const probe = (
  stream: Record<string, unknown>,
  formatTags?: Record<string, string>,
) => ({
  streams: [{ codec_type: "video", ...stream }],
  format: formatTags ? { tags: formatTags } : {},
});

describe("videoMetaTagsFor — frame rate", () => {
  it("rounds the rate, so 29.97 is 30 and 23.976 is 24", () => {
    expect(names(videoMetaTagsFor(null, 30000 / 1001))).toEqual(["fps:30"]);
    expect(names(videoMetaTagsFor(null, 24000 / 1001))).toEqual(["fps:24"]);
    expect(names(videoMetaTagsFor(null, 60))).toEqual(["fps:60"]);
    expect(names(videoMetaTagsFor(null, 119.88))).toEqual(["fps:120"]);
  });

  it("gives no rate tag without a usable rate", () => {
    for (const fps of [null, 0, 0.2, NaN, Infinity])
      expect(videoMetaTagsFor(null, fps)).toEqual([]);
  });
});

describe("videoMetaTagsFor — variable frame rate", () => {
  it("flags a clip whose two rates disagree", () => {
    const raw = probe({ r_frame_rate: "30/1", avg_frame_rate: "200/9" });
    expect(names(videoMetaTagsFor(raw, null))).toEqual(["vfr:yes"]);
  });

  it("does not flag the same rate written two ways", () => {
    const raw = probe({
      r_frame_rate: "30000/1001",
      avg_frame_rate: "2997/100",
    });
    expect(videoMetaTagsFor(raw, null)).toEqual([]);
  });

  it("does not guess when a rate is missing or unreadable", () => {
    for (const r of [undefined, "0/0", "abc", "30/0"])
      expect(
        videoMetaTagsFor(
          probe({ r_frame_rate: r, avg_frame_rate: "25/1" }),
          null,
        ),
      ).toEqual([]);
  });
});

describe("videoMetaTagsFor — bit depth", () => {
  it("reads bits_per_raw_sample first", () => {
    const raw = probe({ bits_per_raw_sample: "12", pix_fmt: "yuv420p10le" });
    expect(names(videoMetaTagsFor(raw, null))).toEqual(["bit:12"]);
  });

  it("falls back to the depth pix_fmt names", () => {
    const bitsOf = (pix_fmt: string) => videoInfo(probe({ pix_fmt }))?.bits;
    expect(bitsOf("yuv420p10le")).toBe(10);
    expect(bitsOf("yuv422p12be")).toBe(12);
    expect(bitsOf("p010le")).toBe(10);
    expect(bitsOf("gbrp10le")).toBe(10);
    expect(bitsOf("yuv420p")).toBe(8);
    expect(bitsOf("yuvj420p")).toBe(8);
    expect(bitsOf("nv12")).toBe(8);
  });

  it("gives no depth for what does not name one", () => {
    for (const pix_fmt of ["rgb48le", "rgb24", "pal8", "", "yuv420p99le"])
      expect(videoMetaTagsFor(probe({ pix_fmt }), null)).toEqual([]);
    expect(videoMetaTagsFor(probe({ bits_per_raw_sample: "0" }), null)).toEqual(
      [],
    );
  });
});

describe("videoMetaTagsFor — gamma", () => {
  it("tags HLG and PQ", () => {
    expect(
      names(videoMetaTagsFor(probe({ color_transfer: "arib-std-b67" }), null)),
    ).toEqual(["gamma:hlg"]);
    expect(
      names(videoMetaTagsFor(probe({ color_transfer: "smpte2084" }), null)),
    ).toEqual(["gamma:pq"]);
  });

  it("gives an SDR or unknown transfer no tag, and does not detect log", () => {
    for (const color_transfer of ["bt709", "unknown", "log100", "smpte170m"])
      expect(videoMetaTagsFor(probe({ color_transfer }), null)).toEqual([]);
  });
});

describe("videoInfo", () => {
  it("skips an embedded cover picture", () => {
    const info = videoInfo({
      streams: [
        {
          codec_type: "video",
          disposition: { attached_pic: 1 },
          pix_fmt: "yuvj444p",
        },
        { codec_type: "video", pix_fmt: "yuv420p10le" },
      ],
    });
    expect(info?.bits).toBe(10);
  });

  it("reads the start timecode from the container or any stream", () => {
    expect(videoInfo(probe({}, { timecode: "01:02:03:04" }))?.timecode).toBe(
      "01:02:03:04",
    );
    const mov = {
      streams: [
        { codec_type: "video" },
        { codec_type: "data", tags: { timecode: "10:00:00;00" } },
      ],
    };
    expect(videoInfo(mov)?.timecode).toBe("10:00:00;00");
    expect(videoInfo(probe({ tags: { timecode: "soon" } }))?.timecode).toBe(
      null,
    );
  });

  it("leaves out unknown color names", () => {
    const info = videoInfo(
      probe({ color_transfer: "unknown", color_primaries: "unspecified" }),
    );
    expect(info?.transfer).toBeNull();
    expect(info?.primaries).toBeNull();
  });

  it("gives nothing for output without a picture stream", () => {
    for (const raw of [null, "x", {}, { streams: [{ codec_type: "audio" }] }])
      expect(videoInfo(raw)).toBeNull();
  });
});

describe("autoMetaTagsFor — a video's picture (#709)", () => {
  const raw = probe({
    r_frame_rate: "60/1",
    avg_frame_rate: "60/1",
    bits_per_raw_sample: "10",
    color_transfer: "arib-std-b67",
  });

  it("adds the picture's tags to a video", () => {
    expect(
      names(
        autoMetaTagsFor({
          kind: "video",
          width: null,
          height: null,
          duration: null,
          codec: null,
          fps: 59.94,
          raw,
        }),
      ),
    ).toEqual(["bit:10", "fps:60", "gamma:hlg"]);
  });

  it("gives an animated image no frame rate or picture tags", () => {
    expect(
      autoMetaTagsFor({
        kind: "image",
        width: null,
        height: null,
        duration: null,
        codec: null,
        fps: 10,
        raw,
      }),
    ).toEqual([]);
  });
});

describe("backfillAutoMetaTags for videos (#709)", () => {
  let db: DB;
  afterEach(() => db.close());

  it("derives the picture's tags from files.fps and files.meta", async () => {
    let rootId: number;
    ({ db, rootId } = newDb());
    const id = insertFile(db, rootId, { relPath: "a.mov" });
    db.prepare("UPDATE files SET fps = ?, meta = ? WHERE id = ?").run(
      30000 / 1001,
      JSON.stringify(
        probe({
          r_frame_rate: "30/1",
          avg_frame_rate: "200/9",
          pix_fmt: "yuv420p10le",
          color_transfer: "smpte2084",
        }),
      ),
      id,
    );
    await backfillAutoMetaTags(db);
    expect(
      fileTags(db, id)
        .map((t) => `${t.namespace}:${t.name}`)
        .sort(),
    ).toEqual(["bit:10", "fps:30", "gamma:pq", "vfr:yes"]);
  });
});

describe("videos probed with the bundled ffprobe", () => {
  let dir: string;
  const make = (name: string, input: string, args: string[]) => {
    const file = path.join(dir, name);
    execFileSync(FFMPEG, [
      "-loglevel",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      input,
      ...args,
      file,
    ]);
    return file;
  };
  const tagsOf = async (file: string) => {
    const meta = await extractMeta(file, "video");
    return names(videoMetaTagsFor(meta.raw, meta.fps));
  };

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-video-tags-"));
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("reads a 10-bit HLG ProRes clip with a timecode", async () => {
    const file = make("a.mov", "testsrc=d=1:s=64x64:r=25", [
      "-vf",
      "setparams=color_trc=arib-std-b67:color_primaries=bt2020:colorspace=bt2020nc",
      "-c:v",
      "prores_ks",
      "-pix_fmt",
      "yuv422p10le",
      "-timecode",
      "01:02:03:04",
    ]);
    expect(await tagsOf(file)).toEqual(["bit:10", "fps:25", "gamma:hlg"]);
    const info = videoInfo((await extractMeta(file, "video")).raw);
    expect(info?.primaries).toBe("bt2020");
    expect(info?.timecode).toBe("01:02:03:04");
  });

  it("reads an 8-bit 29.97 fps clip as fps:30 and constant", async () => {
    const file = make("b.mp4", "testsrc=d=1:s=64x64:r=30000/1001", [
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
    ]);
    expect(await tagsOf(file)).toEqual(["bit:8", "fps:30"]);
  });

  it("flags a clip with dropped frames as variable", async () => {
    const file = make("c.mp4", "testsrc=d=2:s=64x64:r=30", [
      "-vf",
      "select='lt(n\\,30)+not(mod(n\\,3))'",
      "-fps_mode",
      "vfr",
      "-c:v",
      "libx264",
    ]);
    expect(await tagsOf(file)).toContain("vfr:yes");
  });
});

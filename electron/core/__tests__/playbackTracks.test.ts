import { describe, expect, it } from "vitest";
import {
  hasRemuxVideo,
  isRemuxedVideo,
  needsVideoPreview,
  switchesToPreview,
} from "../../../shared/playbackTracks.js";

describe("playback track rules", () => {
  describe("needsVideoPreview", () => {
    it("is false for codecs the built-in player decodes", () => {
      for (const codec of ["h264", "hevc", "vp8", "vp9", "av1"]) {
        expect(needsVideoPreview(codec)).toBe(false);
      }
    });

    it("is true for codecs that need an H.264 preview", () => {
      for (const codec of ["prores", "mjpeg", "mpeg4"]) {
        expect(needsVideoPreview(codec)).toBe(true);
      }
    });

    it("is false when the codec is unknown", () => {
      expect(needsVideoPreview(null)).toBe(false);
      expect(needsVideoPreview(undefined)).toBe(false);
      expect(needsVideoPreview("")).toBe(false);
    });
  });

  describe("switchesToPreview", () => {
    it("is true only for hevc", () => {
      expect(switchesToPreview("hevc")).toBe(true);
      for (const codec of [
        "h264",
        "vp8",
        "vp9",
        "av1",
        "prores",
        "",
        null,
        undefined,
      ]) {
        expect(switchesToPreview(codec)).toBe(false);
      }
    });
  });

  describe("isRemuxedVideo", () => {
    it("is true for remux containers regardless of extension case", () => {
      for (const ext of [
        "mkv",
        "MKV",
        "Mkv",
        "avi",
        "AVI",
        "wmv",
        "flv",
        "ts",
      ]) {
        expect(isRemuxedVideo("h264", ext)).toBe(true);
        expect(isRemuxedVideo(null, ext)).toBe(true);
      }
    });

    it("is false for an mp4 with a playable codec", () => {
      expect(isRemuxedVideo("h264", "mp4")).toBe(false);
      expect(isRemuxedVideo("hevc", "MP4")).toBe(false);
      expect(isRemuxedVideo("av1", "mp4")).toBe(false);
    });

    it("is true for an mp4 with a codec that needs the preview", () => {
      expect(isRemuxedVideo("prores", "mp4")).toBe(true);
      expect(isRemuxedVideo("mjpeg", "MP4")).toBe(true);
    });

    it("is false when both codec and extension are null", () => {
      expect(isRemuxedVideo(null, null)).toBe(false);
    });
  });

  describe("hasRemuxVideo", () => {
    it("is true for a video stream with an index, as an object or JSON text", () => {
      const metadata = {
        streams: [
          { index: 0, codec_type: "video" },
          { index: 1, codec_type: "audio" },
        ],
      };
      expect(hasRemuxVideo(metadata)).toBe(true);
      expect(hasRemuxVideo(JSON.stringify(metadata))).toBe(true);
    });

    it("is false when the only video stream is a cover image", () => {
      const coverOnly = {
        streams: [
          { index: 0, codec_type: "audio" },
          {
            index: 1,
            codec_type: "video",
            disposition: { attached_pic: 1 },
          },
        ],
      };
      expect(hasRemuxVideo(coverOnly)).toBe(false);
      expect(hasRemuxVideo(JSON.stringify(coverOnly))).toBe(false);
    });

    it("is true when a real video stream sits alongside a cover image", () => {
      const withCover = {
        streams: [
          { index: 0, codec_type: "video", disposition: { attached_pic: 1 } },
          { index: 1, codec_type: "video", disposition: { attached_pic: 0 } },
        ],
      };
      expect(hasRemuxVideo(withCover)).toBe(true);
    });

    it("is false for a missing index, audio only, null, and broken JSON", () => {
      expect(hasRemuxVideo({ streams: [{ codec_type: "video" }] })).toBe(false);
      expect(
        hasRemuxVideo({ streams: [{ index: 1.5, codec_type: "video" }] }),
      ).toBe(false);
      expect(
        hasRemuxVideo({ streams: [{ index: 0, codec_type: "audio" }] }),
      ).toBe(false);
      expect(hasRemuxVideo(null)).toBe(false);
      expect(hasRemuxVideo("{not json")).toBe(false);
      expect(hasRemuxVideo({})).toBe(false);
    });
  });
});

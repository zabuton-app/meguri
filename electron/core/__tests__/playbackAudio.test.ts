import { describe, expect, it } from "vitest";
import {
  defaultAudioTrack,
  directAacTracks,
  needsAacAudio,
} from "../playbackAudio.js";

const video = { codec_type: "video", index: 2 };
const aac = { codec_type: "audio", codec_name: "aac", index: 3 };
const ac3 = { codec_type: "audio", codec_name: "ac3", index: 4 };

describe("needsAacAudio", () => {
  it.each(["aac", "opus", "flac", undefined])("leaves %s alone", (codec) => {
    expect(needsAacAudio(codec)).toBe(false);
  });

  it.each(["ac3", "dts"])("converts %s", (codec) => {
    expect(needsAacAudio(codec)).toBe(true);
  });
});

describe("defaultAudioTrack", () => {
  it("counts only audio streams before the default", () => {
    const streams = [video, aac, { ...ac3, disposition: { default: 1 } }];
    expect(defaultAudioTrack(JSON.stringify({ streams }))).toBe(1);
  });

  it("falls back to zero without a default or usable streams", () => {
    expect(defaultAudioTrack({ streams: [video, ac3, aac] })).toBe(0);
    expect(defaultAudioTrack({ streams: [video] })).toBe(0);
    expect(defaultAudioTrack("{")).toBe(0);
  });
});

describe("directAacTracks", () => {
  it("ignores unplayable audio when the default is playable", () => {
    const streams = [video, ac3, { ...aac, disposition: { default: 1 } }];
    expect(directAacTracks({ streams })).toBeUndefined();
  });

  it("pairs the audio position with the primary video stream index", () => {
    const cover = {
      ...video,
      index: 0,
      disposition: { attached_pic: 1, default: 1 },
    };
    const audio = { ...ac3, disposition: { default: 1 } };
    const other = { ...video, index: 5 };
    const streams = [cover, video, aac, audio, other];
    expect(directAacTracks({ streams })).toEqual({ audio: 1, video: 2 });

    const marked = { ...other, disposition: { default: 1 } };
    const raw = JSON.stringify({ streams: [cover, video, aac, audio, marked] });
    expect(directAacTracks(raw)).toEqual({ audio: 1, video: 5 });
    expect(directAacTracks({ streams: [cover, ac3] })).toBeUndefined();
  });

  it("requires a usable video index", () => {
    expect(directAacTracks("{")).toBeUndefined();
    expect(directAacTracks({ streams: [ac3] })).toBeUndefined();
    for (const index of [undefined, -1, 0.5, "2"]) {
      const streams = [{ ...video, index }, ac3];
      expect(directAacTracks({ streams })).toBeUndefined();
    }
  });
});

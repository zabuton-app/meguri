export const REMUX_CONTAINERS = new Set(["mkv", "avi", "wmv", "flv", "ts"]);
export const PREVIEW_AUDIO_TRACK_PARAM = "audioTrack";
// Asks the media server for the H.264 preview whatever the codec. The player
// sets it when this machine cannot decode a codec it usually can (HEVC
// without a hardware decoder, #413).
export const FORCE_VIDEO_PREVIEW_PARAM = "preview";
export const DEFAULT_AUDIO_TRACK = -1;

interface Stream {
  index?: number;
  codec_type?: string;
  disposition?: { attached_pic?: number };
}

function streams(raw: unknown): Stream[] {
  try {
    const data = (typeof raw === "string" ? JSON.parse(raw) : raw) as {
      streams?: Stream[];
    } | null;
    return Array.isArray(data?.streams) ? data.streams.filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function hasRemuxVideo(raw: unknown): boolean {
  return streams(raw).some(
    (stream) =>
      stream.codec_type === "video" &&
      !stream.disposition?.attached_pic &&
      Number.isSafeInteger(stream.index),
  );
}

// Video codecs the built-in player decodes, checked in the built app (#294).
// HEVC decodes only where the machine has a hardware decoder, which the codec
// cannot tell, so it plays directly and the player switches to the preview
// when it fails (see `switchesToPreview`).
const PLAYABLE_VIDEO_CODECS = new Set(["h264", "hevc", "vp8", "vp9", "av1"]);

/**
 * Whether a video plays through an H.264 preview the media server encodes:
 * any codec the player cannot decode, such as ProRes, MPEG-4 Part 2 or MJPEG.
 * An unknown codec (not probed yet) keeps the direct or copy path.
 */
export function needsVideoPreview(codec: string | null | undefined): boolean {
  return !!codec && !PLAYABLE_VIDEO_CODECS.has(codec);
}

/** Whether the player retries a video that fails to decode as the preview. */
export function switchesToPreview(codec: string | null | undefined): boolean {
  return codec === "hevc";
}

export function isRemuxedVideo(
  codec: string | null,
  ext: string | null,
): boolean {
  return (
    needsVideoPreview(codec) || REMUX_CONTAINERS.has(ext?.toLowerCase() ?? "")
  );
}

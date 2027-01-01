// The columns of `files` that the audio search directives compare (#961):
// `samplerate:`, `bitdepth:`, `channels:` and `bitrate:`. Read from the stored
// probe output the way the detail view reads it (audioInfo), so a search and
// the details never disagree.
import { audioInfo } from "../../shared/audioInfo.js";

export const AUDIO_COLUMNS = [
  "sample_rate",
  "bit_depth",
  "channels",
  "bit_rate",
] as const;

/** The values of AUDIO_COLUMNS, in order, from a file's probe output: null
 *  for each one it does not give, and for all when it holds no audio. */
export function audioColumnValues(
  raw: unknown,
): [number | null, number | null, number | null, number | null] {
  const info = audioInfo(raw);
  return [
    info?.sampleRate ?? null,
    info?.bits ?? null,
    info?.channels ?? null,
    info?.bitRate ?? null,
  ];
}

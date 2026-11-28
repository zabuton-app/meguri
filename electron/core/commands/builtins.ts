// The commands Meguri ships (#744): conversions for editing software that does
// not read what phones and cameras record (DaVinci Resolve on Linux does not
// decode AAC audio). Defined in the same format as a user's own, so the user
// can copy one and change it. The renderer shows their names translated, by id
// (`command.builtin.<id>`); `name` is what logs and other builds see.
import type { Command } from "../../../shared/commands.js";

export const BUILTIN_COMMANDS: readonly Command[] = [
  {
    // The video as it is, the audio as PCM. MOV, since MP4 does not carry PCM.
    id: "builtin.pcm-mov",
    name: "Convert audio to PCM (MOV)",
    program: "{ffmpeg}",
    args: [
      "-hide_banner",
      "-i",
      "{path}",
      "-c:v",
      "copy",
      "-c:a",
      "pcm_s16le",
      "{output:.mov}",
    ],
    run: "each",
    kinds: ["video"],
  },
  {
    id: "builtin.dnxhr-hq",
    name: "Convert to DNxHR HQ (MOV)",
    program: "{ffmpeg}",
    args: [
      "-hide_banner",
      "-i",
      "{path}",
      "-c:v",
      "dnxhd",
      "-profile:v",
      "dnxhr_hq",
      "-pix_fmt",
      "yuv422p",
      "-c:a",
      "pcm_s16le",
      "{output:.mov}",
    ],
    run: "each",
    kinds: ["video"],
  },
  {
    id: "builtin.prores-422",
    name: "Convert to ProRes 422 (MOV)",
    program: "{ffmpeg}",
    args: [
      "-hide_banner",
      "-i",
      "{path}",
      "-c:v",
      "prores_ks",
      "-profile:v",
      "2",
      "-pix_fmt",
      "yuv422p10le",
      "-c:a",
      "pcm_s16le",
      "{output:.mov}",
    ],
    run: "each",
    kinds: ["video"],
  },
];

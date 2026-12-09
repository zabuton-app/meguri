// Resolved paths to the bundled ffmpeg / ffprobe binaries, or to the system
// ones when a package names their directory. When packaged in asar, native
// binaries live in app.asar.unpacked (see electron-builder asarUnpack), so the
// static paths need rewriting at runtime.
import path from "node:path";
import { ffmpegPath, ffprobePath } from "@zabuton-app/ffmpeg-binaries";

function unpacked(p: string): string {
  return p.replace("app.asar", "app.asar.unpacked");
}

/** The bundled executable, or the one in `systemDir`: a package that depends
 *  on the system FFmpeg (and installs with ZABUTON_FFMPEG_SKIP_DOWNLOAD=1)
 *  names the directory in MEGURI_FFMPEG_DIR. Set explicitly rather than
 *  inferred from a missing bundled file, so a build that lost its bundled
 *  FFmpeg by mistake still fails visibly, and ffmpeg and ffprobe always come
 *  from the same place. */
export function toolPath(
  bundled: string | null,
  name: string,
  systemDir: string | undefined = process.env.MEGURI_FFMPEG_DIR,
): string {
  if (systemDir) return path.join(systemDir, name);
  return unpacked(bundled || name);
}

export const FFMPEG = toolPath(ffmpegPath, "ffmpeg");
export const FFPROBE = toolPath(ffprobePath, "ffprobe");

/** Input options for every FFmpeg or ffprobe run that reads a library file,
 *  placed before its `-i` (or, for ffprobe, its file). Left to itself, FFmpeg
 *  picks the demuxer from the file's content, whatever its extension, and a
 *  playlist or manifest demuxer (dash, hls, concat, imf) then reads the files
 *  the content names, wherever they are. Limited to the containers of the
 *  extensions the scanner lists (scan.ts), a file is read as itself or not at
 *  all. Names are FFmpeg's demuxer names: "mov" stands for
 *  "mov,mp4,m4a,3gp,3g2,mj2" (also HEIF and AVIF) and "matroska" for
 *  "matroska,webm". image2 is how older FFmpeg opens a still by its
 *  extension; webp_anim, how newer FFmpeg opens an animated WebP. */
export const LIBRARY_INPUT_ARGS: readonly string[] = [
  "-format_whitelist",
  [
    "mov",
    "matroska",
    "avi",
    "asf",
    "flv",
    "mpegts",
    "mp3",
    "aac",
    "flac",
    "ogg",
    "wav",
    "image2",
    "jpeg_pipe",
    "png_pipe",
    "apng",
    "gif",
    "webp_pipe",
    "webp_anim",
    "bmp_pipe",
    "tiff_pipe",
  ].join(","),
];

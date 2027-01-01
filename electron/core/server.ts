// Local HTTP media server on 127.0.0.1 (Range support).
//
// Policy: Chromium's <video> can play MP4(H.264)/WebM etc. with Range seeking
// (even with non-faststart where moov is at the end, it can read it via a Range request to the tail).
// Directly playable files use Range for full seeking. Containers Chromium
// cannot demux (mkv/avi/wmv/flv/ts) are remuxed on the fly to fragmented MP4 with ffmpeg
// and served. Audio the built-in player cannot decode, such as Dolby Digital or
// DTS, is converted to AAC. Video it cannot decode, such as ProRes or MPEG-4
// Part 2, uses an H.264 preview instead of stream copy, and so does any video
// asked for with ?preview=1 (HEVC on a machine that cannot decode it).
// Both streams support time seeking via ?t=<seconds>.
//
// URLs have the form /ws/<workspaceId>/<kind>/<fileId> (kind = thumb|media|frame|waveform|download).
// Requests must include X-Api-Token; the Electron session injects it for in-app media loads.
// Resolving the DB by workspace ID lets it serve correctly without depending on the active switch,
// and the browser cache key is naturally separated by ID as well.
// frame returns a single JPEG frame at ?t=<seconds> (for seek preview).
// waveform returns a PNG of an audio file's whole waveform (for the filmstrip).
// download returns the original file as an attachment: no remux or preview, Range kept.
//
// /pets/<petId>/spritesheet serves the sheet of a pet in the Codex format (codexPets.ts).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import {
  defaultAudioTrack,
  directAacTracks,
  needsAacAudio,
} from "./playbackAudio.js";
import type { Core } from "./index.js";
import { mediaFileOf, thumbPathIfDone } from "./tags.js";
import { isInsideRealRoot, realpathForRootCheck } from "./paths.js";
import { FFMPEG, LIBRARY_INPUT_ARGS } from "./ffmpeg-paths.js";
import { QueueFullError, Semaphore } from "./concurrency.js";
import { DECODE_FFMPEG_THREADS, videoDecodeSlots } from "./mediaConcurrency.js";
import {
  isTaggedHdr,
  previewEncoder,
  previewEncoderArgs,
  videoPreviewFilter,
  supportsToneMapping,
  type PreviewEncoder,
} from "./videoPreview.js";
import { scopedLog } from "./logger.js";
import {
  FORCE_VIDEO_PREVIEW_PARAM,
  PREVIEW_AUDIO_TRACK_PARAM,
  REMUX_CONTAINERS,
  hasRemuxVideo,
  needsVideoPreview,
} from "../../shared/playbackTracks.js";
import { readEmbeddedTracks } from "../../shared/embeddedSubtitles.js";
import { ALL_ID, parseRemoteWorkspaceId } from "../../shared/workspaceIds.js";
import { probePlaybackMetadata } from "./playbackMetadata.js";
import { videoCodecOf } from "./media.js";

const log = scopedLog("server");

// Cap one-shot FFmpeg requests and periods without output in remux streams.
// This prevents corrupt media from pinning a slot indefinitely.
// SIGKILL ensures the child actually dies if it ignores SIGTERM.
const FFMPEG_REQUEST_TIMEOUT_MS = 60_000;
const FFMPEG_KILL_SIGNAL = "SIGKILL" as const;
// Decoding requests (frame grabs, image transcodes) take a slot from the
// process-wide `videoDecodeSlots` pool shared with the scan pipeline
// (mediaConcurrency.ts). Remux sessions copy the picture and may encode audio.
// They live as long as playback, so they get their own cap: one long
// movie must not pin a decode slot for hours. The number is a count of
// concurrent playback sessions (a single user rarely has more than a couple
// open at once) rather than anything CPU-derived.
const REMUX_MAX_CONCURRENT = 8;
const remuxSlots = new Semaphore(REMUX_MAX_CONCURRENT);
// Playback can stay open for a long time. Keep its decoders separate from the
// thumbnail and scrub pool, and cap concurrent previews and FFmpeg threads.
const videoPreviewSlots = new Semaphore(2);
// How long a remux or preview reader may drain nothing before it can be cut
// off (see the watchdog in startRemuxSession).
const REMUX_READER_TIMEOUT_MS = 120_000;
// Requests queued for a slot are bounded too, so a burst of frame grabs (or
// a renderer gone haywire) cannot pile up sockets and waiters without limit;
// beyond this the request is shed with 503. A client that disconnects while
// queued is dropped from the queue right away.
const MAX_WAITING = 32;

/**
 * Take a slot on behalf of `res`: null (with the response already ended) when
 * the queue is full or the client went away while waiting.
 */
async function acquireForResponse(
  slots: Semaphore,
  res: http.ServerResponse,
): Promise<(() => void) | null> {
  const gone = new AbortController();
  const onClose = () => gone.abort();
  res.on("close", onClose);
  try {
    return await slots.acquire({
      signal: gone.signal,
      maxWaiting: MAX_WAITING,
    });
  } catch (e) {
    if (e instanceof QueueFullError) {
      if (!res.headersSent) res.writeHead(503, { "Retry-After": "1" }).end();
    } else if (!gone.signal.aborted) {
      // Not the client leaving: don't leave the socket dangling.
      log.warn("slot acquire failed:", e);
      if (!res.headersSent) res.writeHead(500).end();
    }
    return null;
  } finally {
    res.off("close", onClose);
  }
}

// Image formats Chromium cannot decode natively are transcoded to JPEG with ffmpeg on the fly.
// (jpg/png/gif/webp/avif/bmp render directly, so they are served as raw files.)
const TRANSCODE_IMAGES = new Set(["heic", "heif", "tiff"]);
// Video containers served as they are unless their codecs need converting.
// WebM is served as it is without a probe: it holds VP8, VP9 or AV1 with Opus
// or Vorbis, all of which the player decodes.
const DIRECT_CONTAINERS = new Set(["mp4", "m4v", "mov"]);

function ext(p: string): string {
  return path.extname(p).slice(1).toLowerCase();
}

function storedMeta(core: Core, id: number): string | null | undefined {
  const row = core.db.prepare("SELECT meta FROM files WHERE id = ?").get(id) as
    { meta: string | null } | undefined;
  return row?.meta;
}

const CONTENT_TYPES: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mkv: "video/x-matroska",
  mov: "video/quicktime",
  avi: "video/x-msvideo",
  ts: "video/mp2t",
  wmv: "video/x-ms-wmv",
  flv: "video/x-flv",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  tiff: "image/tiff",
  avif: "image/avif",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
  ogg: "audio/ogg",
  // Opus is effectively always Ogg-contained, and audio/opus is not reliably recognized.
  opus: "audio/ogg",
  wav: "audio/wav",
};
const MEDIA_TYPES = new Set(Object.values(CONTENT_TYPES));

function contentType(p: string): string {
  return CONTENT_TYPES[ext(p)] ?? "application/octet-stream";
}

/** Whether this server can answer with `type`: none of them runs script. */
export function isMediaContentType(type: string | undefined): boolean {
  return type !== undefined && MEDIA_TYPES.has(type);
}

type ParsedRange = [number, number] | "invalid" | null;

function parseRange(header: string | undefined, len: number): ParsedRange {
  if (!header || len === 0) return null;
  const m = header.trim().match(/^bytes=(\d*)-(\d*)$/);
  if (!m) return "invalid";
  if (!m[1] && !m[2]) return "invalid";

  let start: number;
  let end: number;
  if (!m[1]) {
    // Suffix range: bytes=-500 means the final 500 bytes.
    const suffixLen = parseInt(m[2], 10);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return "invalid";
    start = Math.max(0, len - suffixLen);
    end = len - 1;
  } else {
    start = parseInt(m[1], 10);
    // Open-ended goes to the tail (memory-safe since createReadStream streams it).
    end = m[2] ? parseInt(m[2], 10) : len - 1;
  }
  if (!Number.isFinite(start) || !Number.isFinite(end)) return "invalid";
  end = Math.min(end, len - 1);
  if (start > end || start > len - 1) return "invalid";
  return [start, end];
}

/**
 * Start the media server. Takes a function that resolves a Core from a workspace ID.
 * Returns the bound port and the underlying server (the latter lets callers/tests close it).
 */
export function startServer(
  resolveWorkspace: (id: string) => Core | null,
  authToken: string,
  peerMedia?: PeerMedia,
  petSheet?: PetSheet,
): Promise<{ port: number; server: http.Server }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      // handle() catches its own errors; nothing to await here.
      void handle(req, res, resolveWorkspace, authToken, peerMedia, petSheet);
    });
    server.on("error", () => resolve({ port: 0, server }));
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        port: typeof addr === "object" && addr ? addr.port : 0,
        server,
      });
    });
  });
}

const AUTH_HEADER = "x-api-token";

/**
 * Relays a request for a peer's workspace (`remoteId` is `remote:<peer>:<host>`);
 * false when there is nothing to relay it to, which answers 404.
 */
export type PeerMedia = (
  remoteId: string,
  kind: string,
  fileId: string,
  search: string,
  req: http.IncomingMessage,
  res: http.ServerResponse,
) => boolean;

/** The canonical path of a pet's spritesheet, checked; null if unknown. */
export type PetSheet = (petId: string) => Promise<string | null>;

const PET_ROUTE = /^\/pets\/([^/]+)\/spritesheet$/;
// The renderer's URL carries the sheet's version, so what it names never
// changes.
const PET_CACHE_CONTROL = "private, max-age=31536000, immutable";

// URLs have the form /ws/<workspaceId>/<kind>/<fileId>. A peer's workspace ID
// has colons, which the renderer may or may not have percent-encoded.
const ROUTE = /^\/ws\/([^/]+)\/(thumb|media|frame|waveform|download)\/(\d+)$/;
const LOCAL_ID = /^[0-9a-f]+$/;

// Each workspace's roots as resolved for the path check, kept for the
// workspace's lifetime: resolving the root again on every request would walk
// a network share twice per request. Core.init has already resolved the root,
// so a root re-pointed while the workspace is open is picked up when it is
// opened again; until then its files are refused, not served from the old
// place. A failed resolution is dropped, so a root that comes back (a
// remounted drive) is resolved again.
const realRoots = new WeakMap<Core, Map<string, Promise<string>>>();

function realRootOf(core: Core, root: string): Promise<string> {
  let roots = realRoots.get(core);
  if (!roots) {
    roots = new Map();
    realRoots.set(core, roots);
  }
  const known = roots.get(root);
  if (known) return known;
  const real = realpathForRootCheck(root);
  roots.set(root, real);
  real.catch(() => {
    if (roots.get(root) === real) roots.delete(root);
  });
  return real;
}

/**
 * realPathInsideRoot, with the root resolved once per Core (realRootOf): the
 * canonical path of `abs` when it is inside `root`, or null. Everything after
 * the check reads this path, not `abs`, which the OS would resolve again.
 */
async function realInsideRoot(
  core: Core,
  abs: string,
  root: string,
): Promise<string | null> {
  try {
    const [realAbs, realRoot] = await Promise.all([
      realpathForRootCheck(abs),
      realRootOf(core, root),
    ]);
    return isInsideRealRoot(realAbs, realRoot) ? realAbs : null;
  } catch {
    return null;
  }
}

async function handle(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  resolveWorkspace: (id: string) => Core | null,
  authToken: string,
  peerMedia: PeerMedia | undefined,
  petSheet: PetSheet | undefined,
) {
  try {
    // The renderer origin (localhost:5173 in dev, file:// in prod) differs from
    // this server's 127.0.0.1 origin, so fetch()/canvas need CORS to read media
    // bytes (e.g. copy-image-to-clipboard). Safe to allow broadly: auth is the
    // x-api-token header, injected by the app's webRequest layer — cross-origin
    // pages in external browsers never have it and get 401.
    res.setHeader("Access-Control-Allow-Origin", "*");
    // Answer CORS preflight before routing/token checks so OPTIONS gets a
    // proper preflight response (Allow-Methods/Headers) instead of being
    // treated as a media request. Keeps any future non-simple fetch (custom
    // headers/methods) from the renderer working.
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
        "Access-Control-Allow-Headers": AUTH_HEADER,
        "Access-Control-Max-Age": "600",
      });
      res.end();
      return;
    }
    const url = new URL(req.url ?? "", "http://127.0.0.1");
    const pet = url.pathname.match(PET_ROUTE);
    const m = url.pathname.match(ROUTE);
    let petId = "";
    let wsId = "";
    try {
      petId = pet ? decodeURIComponent(pet[1]) : "";
      wsId = m ? decodeURIComponent(m[1]) : "";
    } catch {
      // malformed escape: falls through to 400
    }
    const remote = parseRemoteWorkspaceId(wsId);
    if (!petId && (!m || (!remote && !LOCAL_ID.test(wsId)))) {
      res.writeHead(400).end();
      return;
    }
    const header = req.headers[AUTH_HEADER];
    const token = Array.isArray(header) ? header[0] : header;
    if (token !== authToken) {
      res.writeHead(401).end();
      return;
    }
    if (!m) {
      const sheet = (await petSheet?.(petId)) ?? null;
      if (res.destroyed || res.writableEnded) return;
      if (!sheet) {
        res.writeHead(404).end();
        return;
      }
      await serveFile(req, res, sheet, PET_CACHE_CONTROL);
      return;
    }
    const [, , kind, idStr] = m;
    if (remote) {
      // ALL_ID is a view over workspaces, not one that has media.
      const relayed =
        remote.hostId !== ALL_ID &&
        peerMedia?.(wsId, kind, idStr, url.search, req, res);
      if (!relayed) res.writeHead(404).end();
      return;
    }
    const core = resolveWorkspace(wsId);
    if (!core) {
      res.writeHead(404).end();
      return;
    }
    const id = Number(idStr);

    if (kind === "thumb") {
      const tp = thumbPathIfDone(core.db, id);
      const thumb =
        tp != null ? await realInsideRoot(core, tp, core.thumbsDir()) : null;
      if (res.destroyed || res.writableEnded) return;
      if (!thumb) {
        res.writeHead(404).end();
        return;
      }
      // Thumbnails are revalidated on every load (see THUMB_CACHE_CONTROL);
      // the ETag makes an unchanged one a cheap 304.
      await serveFile(req, res, thumb, THUMB_CACHE_CONTROL);
      return;
    }

    const file = mediaFileOf(core.db, id);
    if (!file) {
      res.writeHead(404).end();
      return;
    }
    // The stored path names the file (its extension, the download's name);
    // `real`, the canonical path that was checked, is what is read.
    const abs = file.absPath;
    const real = await realInsideRoot(core, abs, core.root);
    if (res.destroyed || res.writableEnded) return;
    if (!real) {
      res.writeHead(403).end();
      return;
    }

    if (kind === "download") {
      await serveFile(req, res, real, undefined, {
        "Content-Disposition": contentDisposition(path.basename(abs)),
      });
      return;
    }

    if (kind === "frame") {
      // Serve a frame for seek preview (extract a single frame at the ?t=seconds position).
      const t = Number(url.searchParams.get("t") ?? "0");
      const q = parseFrameQuality(url.searchParams.get("q"));
      serveFrame(res, real, isFinite(t) && t > 0 ? t : 0, q);
      return;
    }

    if (kind === "waveform") {
      if (file.kind !== "audio") {
        res.writeHead(404).end();
        return;
      }
      serveWaveform(res, real);
      return;
    }

    // kind === "media"
    const startT = url.searchParams.get("t");
    const parsed = startT != null ? Number(startT) : NaN;
    const start = Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
    const extension = ext(abs);
    const remuxContainer = REMUX_CONTAINERS.has(extension);
    let metadata: unknown;
    let codec = file.codec;
    // A scan can publish the file before writing its codec. Read the codec
    // the scan would store, so an early open of a previewed codec gets its preview.
    // Only where these requests probe anyway: a HEAD for a remux container
    // gets video/mp4 whatever the codec, and other containers play directly.
    if (
      file.kind === "video" &&
      codec == null &&
      (remuxContainer
        ? req.method !== "HEAD"
        : DIRECT_CONTAINERS.has(extension))
    ) {
      metadata = await probePlaybackMetadata(real, storedMeta(core, id));
      if (res.destroyed || res.writableEnded) return;
      codec = videoCodecOf(metadata);
    }
    // Repack unsupported containers. A codec the player cannot decode needs a
    // conversion even when it lives in a container Chromium can demux, such
    // as MOV, and so does one the player could not decode after all.
    const videoPreview =
      file.kind === "video" &&
      (needsVideoPreview(codec) ||
        url.searchParams.get(FORCE_VIDEO_PREVIEW_PARAM) === "1");
    const remux = videoPreview || remuxContainer;
    const directAac =
      !videoPreview &&
      file.kind === "video" &&
      DIRECT_CONTAINERS.has(extension);
    const requested = url.searchParams.get(PREVIEW_AUDIO_TRACK_PARAM);
    const needsStreams =
      directAac || (remux && (requested !== null || req.method !== "HEAD"));
    if (needsStreams && metadata === undefined) {
      metadata = await probePlaybackMetadata(real, storedMeta(core, id));
      if (res.destroyed || res.writableEnded) return;
    }

    // Chromium can show the picture while silently dropping default audio it
    // cannot decode, such as Dolby Digital or DTS. Preserve the primary video
    // and convert just the default audio.
    const directTrack = directAac ? directAacTracks(metadata) : undefined;
    if (directTrack) {
      if (req.method === "HEAD") {
        res.writeHead(200, { "Content-Type": "video/mp4" }).end();
        return;
      }
      serveRemux(res, real, start, "aac", directTrack.audio, directTrack.video);
      return;
    }
    if (remux) {
      const tracks = readEmbeddedTracks(metadata, "audio");
      let audioTrack: number | undefined;
      if (requested !== null) {
        const audio = /^\d+$/.test(requested) ? Number(requested) : -1;
        if (
          !Number.isSafeInteger(audio) ||
          audio < 0 ||
          audio >= tracks.length ||
          (!videoPreview && !hasRemuxVideo(metadata))
        ) {
          res.writeHead(400).end();
          return;
        }
        audioTrack = audio;
      }
      if (req.method === "HEAD") {
        res.writeHead(200, { "Content-Type": "video/mp4" }).end();
        return;
      }
      // Convert to AAC whatever track FFmpeg's automatic selection may pick
      // when one of them cannot be copied into a stream the player decodes.
      const aac =
        audioTrack !== undefined
          ? needsAacAudio(tracks[audioTrack].codec)
          : tracks.some(({ codec }) => needsAacAudio(codec));
      let mode: RemuxMode = videoPreview ? "preview" : aac ? "aac" : "copy";
      if (videoPreview && isTaggedHdr(metadata)) {
        const toneMap = await supportsToneMapping();
        if (res.destroyed || res.writableEnded) return;
        if (toneMap) mode = "preview-hdr";
      }
      serveRemux(
        res,
        real,
        start,
        mode,
        audioTrack,
        undefined,
        defaultAudioTrack(metadata),
      );
      return;
    }
    // Chromium-unsupported image formats (heic/heif/tiff) are transcoded to JPEG.
    if (TRANSCODE_IMAGES.has(extension)) {
      serveTranscodedImage(res, real);
      return;
    }
    // Everything else (mp4/mov/webm/images) is served via Range = full seeking.
    await serveFile(req, res, real);
  } catch (e) {
    if (e instanceof QueueFullError) {
      if (!res.headersSent && !res.destroyed)
        res.writeHead(503, { "Retry-After": "1" }).end();
      return;
    }
    log.error("request failed:", req.method, req.url ?? "", e);
    if (!res.headersSent) res.writeHead(500).end();
  }
}

/**
 * If-None-Match may be a comma-separated list, a repeated header (string[]),
 * `*`, and each entry may carry a weak `W/` prefix — 304 revalidation uses the
 * weak comparison, so strip the prefix before comparing against our ETag.
 */
function etagMatches(
  header: string | string[] | undefined,
  etag: string,
): boolean {
  if (!header) return false;
  const raw = Array.isArray(header) ? header.join(",") : header;
  return raw.split(",").some((entry) => {
    const tag = entry.trim();
    if (tag === "*") return true;
    return (tag.startsWith("W/") ? tag.slice(2) : tag) === etag;
  });
}

// Revalidate a cached thumbnail on every load instead of trusting it for a
// while. The renderer's `?v=` cache buster is a per-view counter, not a
// persistent version, so a view can ask for a regenerated thumbnail under a
// `?v=` another view already cached with the old picture (#295). The ETag
// below answers an unchanged thumbnail with a 304.
const THUMB_CACHE_CONTROL = "no-cache";

/**
 * Content-Disposition for a download. The plain `filename` is an ASCII
 * fallback for old clients; `filename*` (RFC 5987) carries the real name.
 */
export function contentDisposition(name: string): string {
  const fallback = name.replace(/[^\x20-\x7e]|["\\]/g, "_");
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

/**
 * Open `file`, a canonical path already checked to be inside its root, and
 * make sure what was opened is still that file: a directory on the way
 * replaced by a link between the check and the open would make the open land
 * elsewhere. The path must still resolve to itself, and to the very file the
 * handle holds. Null when it does not, or the file is gone or is not a file.
 * Reads then go through the handle, so nothing resolves the path again.
 */
async function openChecked(
  file: string,
): Promise<{ handle: fs.promises.FileHandle; st: fs.Stats } | null> {
  let handle: fs.promises.FileHandle;
  try {
    // Async throughout: a synchronous call on a network FS (SMB) would block
    // the main-process event loop (UI/IPC/serving) for every media request.
    handle = await fs.promises.open(file, "r");
  } catch {
    return null;
  }
  try {
    const st = await handle.stat();
    const again = await realpathForRootCheck(file);
    const named = await fs.promises.stat(again);
    if (
      st.isFile() &&
      again === file &&
      named.dev === st.dev &&
      named.ino === st.ino
    )
      return { handle, st };
  } catch {
    // Gone since it was opened: refused below like a swapped one.
  }
  await handle.close().catch(() => {});
  return null;
}

async function serveFile(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  file: string,
  cacheControl?: string,
  extraHeaders?: http.OutgoingHttpHeaders,
) {
  const opened = await openChecked(file);
  if (!opened) {
    if (!res.headersSent && !res.destroyed) res.writeHead(404).end();
    return;
  }
  const { handle, st } = opened;
  // Closed by the read stream from here on; every answer without a body
  // closes it itself.
  const closeHandle = () => void handle.close().catch(() => {});
  if (res.destroyed || res.writableEnded) {
    closeHandle();
    return;
  }
  const size = st.size;
  const ctype = contentType(file);
  if (cacheControl) {
    res.setHeader("Cache-Control", cacheControl);
    // Weak content validator from stat (regeneration rewrites the file, so
    // size+mtime changes). Answers conditional requests with 304.
    const etag = `"${size}-${Math.trunc(st.mtimeMs)}"`;
    res.setHeader("ETag", etag);
    if (etagMatches(req.headers["if-none-match"], etag)) {
      closeHandle();
      res.writeHead(304).end();
      return;
    }
  }
  const range = parseRange(req.headers["range"], size);
  if (range === "invalid") {
    closeHandle();
    res
      .writeHead(416, {
        "Content-Range": `bytes */${size}`,
        "Accept-Ranges": "bytes",
      })
      .end();
    return;
  }
  if (range) {
    const [start, end] = range;
    res.writeHead(206, {
      "Content-Type": ctype,
      "Accept-Ranges": "bytes",
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Content-Length": end - start + 1,
      ...extraHeaders,
    });
    pipeBody(handle.createReadStream({ start, end }), res, end - start + 1);
  } else {
    res.writeHead(200, {
      "Content-Type": ctype,
      "Accept-Ranges": "bytes",
      "Content-Length": size,
      ...extraHeaders,
    });
    pipeBody(handle.createReadStream(), res, size);
  }
}

// Headers (and Content-Length) are already sent when the body starts, so a
// failed or short read must abort the response: end() would close a body that
// is shorter than announced and leave the client waiting for the missing bytes.
function pipeBody(
  stream: fs.ReadStream,
  res: http.ServerResponse,
  expected: number,
) {
  let sent = 0;
  res.on("close", () => stream.destroy());
  stream.on("error", (err) => res.destroy(err));
  stream.on("data", (chunk) => {
    sent += chunk.length;
  });
  stream.on("end", () => {
    if (sent === expected) res.end();
    else
      res.destroy(
        new Error(`file read ended after ${sent} of ${expected} bytes`),
      );
  });
  stream.pipe(res, { end: false });
}

// Quickly extract a single frame at the given seconds using input seek (-ss before -i) and return it as JPEG.

// A late joiner must receive the stream from its first byte: the fMP4 init
// segment (ftyp+empty_moov) is emitted exactly once at the start, so attaching
// mid-stream would hand the client an unplayable tail. Each session therefore
// keeps the bytes broadcast so far and replays them on attach. Once the kept
// history exceeds this cap the session stops admitting new clients (it is
// removed from the in-flight map) and later requests spawn their own ffmpeg.
const REMUX_HISTORY_MAX_BYTES = 16 * 1024 * 1024;

type RemuxSession = {
  child: ChildProcess;
  clients: Set<http.ServerResponse>;
  releaseSlot: () => void;
  ended: boolean;
  // Bytes broadcast so far, replayed to late joiners while `joinable`.
  history: Buffer[];
  historyBytes: number;
  joinable: boolean;
  // Clients whose socket buffer is full; ffmpeg stdout stays paused until all drain.
  blocked: Map<http.ServerResponse, { since: number; pending: number }>;
};

const remuxInflight = new Map<string, RemuxSession>();

type RemuxMode = "copy" | "aac" | "preview" | "preview-hdr";

function remuxKey(
  file: string,
  start: number | null,
  mode: RemuxMode,
  audioTrack?: number,
  videoTrack?: number,
): string {
  return `${file}\0${start ?? ""}\0${mode}\0${audioTrack ?? ""}\0${videoTrack ?? ""}`;
}

function spawnFfmpegChild(
  args: string[],
  timeout = FFMPEG_REQUEST_TIMEOUT_MS,
): ChildProcess {
  return spawn(FFMPEG, args, {
    stdio: ["ignore", "pipe", "ignore"],
    timeout,
    killSignal: FFMPEG_KILL_SIGNAL,
  });
}

/**
 * Spawn ffmpeg with the standard hardened settings used by all serve* helpers below:
 * stdout piped, stdin/stderr ignored, hard timeout (so a bad input can't pin a request slot),
 * and SIGKILL on the response closing early (browser disconnect, etc).
 * Callers must hold an ffmpeg semaphore slot until the child exits.
 */
function spawnFfmpeg(args: string[], res: http.ServerResponse) {
  const child = spawnFfmpegChild(args);
  res.on("close", () => child.kill("SIGKILL"));
  return child;
}

function endRemuxSession(key: string, session: RemuxSession) {
  if (session.ended) return;
  session.ended = true;
  // A non-joinable session was already evicted and the key may now belong to a
  // newer session for the same file — only delete our own map entry.
  if (remuxInflight.get(key) === session) remuxInflight.delete(key);
  session.releaseSlot();
}

function detachRemuxClient(
  key: string,
  session: RemuxSession,
  res: http.ServerResponse,
) {
  if (!session.clients.delete(res)) return;
  session.blocked.delete(res);
  if (session.clients.size === 0) {
    session.child.kill("SIGKILL");
    endRemuxSession(key, session);
  } else {
    resumeIfDrained(session);
  }
}

function attachRemuxClient(
  key: string,
  session: RemuxSession,
  res: http.ServerResponse,
) {
  session.clients.add(res);
  res.on("close", () => detachRemuxClient(key, session, res));
  // Replay everything broadcast before this client joined (incl. the fMP4
  // init segment, which ffmpeg only emits once per stream).
  for (const chunk of session.history) writeRemuxChunk(session, res, chunk);
}

function resumeIfDrained(session: RemuxSession) {
  if (session.blocked.size === 0 && !session.ended) {
    session.child.stdout?.resume();
  }
}

// Write one chunk to one client, honouring socket backpressure: when a
// client's buffer is full, pause ffmpeg stdout until every blocked client has
// drained, so a stalled reader cannot pile the whole remuxed file into memory.
function writeRemuxChunk(
  session: RemuxSession,
  client: http.ServerResponse,
  chunk: Buffer,
) {
  if (client.writableEnded) return;
  if (!client.headersSent) {
    client.writeHead(200, { "Content-Type": "video/mp4" });
  }
  if (!client.write(chunk)) {
    if (!session.blocked.has(client)) {
      session.blocked.set(client, {
        since: performance.now(),
        pending: client.writableLength,
      });
      client.once("drain", () => {
        session.blocked.delete(client);
        resumeIfDrained(session);
      });
    }
    session.child.stdout?.pause();
  }
}

function broadcastRemuxChunk(
  key: string,
  session: RemuxSession,
  chunk: Buffer,
) {
  if (session.joinable) {
    session.history.push(chunk);
    session.historyBytes += chunk.length;
    if (session.historyBytes > REMUX_HISTORY_MAX_BYTES) {
      // Too much to replay: stop admitting late joiners and free the buffer.
      session.joinable = false;
      session.history = [];
      session.historyBytes = 0;
      if (remuxInflight.get(key) === session) remuxInflight.delete(key);
    }
  }
  for (const client of session.clients) writeRemuxChunk(session, client, chunk);
}

function finishRemuxClients(session: RemuxSession, ok: boolean) {
  for (const client of session.clients) {
    if (client.writableEnded) continue;
    if (!client.headersSent) client.writeHead(ok ? 200 : 500);
    client.end();
  }
}

function startRemuxSession(
  key: string,
  file: string,
  start: number | null,
  res: http.ServerResponse,
  releaseSlot: () => void,
  mode: RemuxMode,
  audioTrack?: number,
  videoTrack?: number,
  // The track a preview plays when none was chosen. A copy leaves the choice
  // to FFmpeg; a preview maps its streams itself.
  defaultAudio = 0,
  // Set for a preview, which serveRemux resolves; unused for a copy.
  encoder?: PreviewEncoder,
) {
  const videoPreview = mode === "preview" || mode === "preview-hdr";
  const slots = videoPreview ? videoPreviewSlots : remuxSlots;
  const args = ["-v", "error"];
  if (videoPreview)
    args.push(
      "-threads",
      String(DECODE_FFMPEG_THREADS),
      // Tone mapping works in 32-bit float and is several times the cost of
      // the scale alone; on one thread a 4K PQ clip barely kept up with
      // playback on a fast desktop core.
      "-filter_threads",
      mode === "preview-hdr" ? String(DECODE_FFMPEG_THREADS) : "1",
    );
  if (start != null && start > 0) args.push("-ss", start.toFixed(3));
  // Keep FFmpeg's automatic picture selection for remux-only containers.
  // The last matching input discard option keeps just the chosen audio track.
  if (!videoPreview && videoTrack === undefined && audioTrack !== undefined)
    args.push("-discard:a", "all", `-discard:a:${audioTrack}`, "none");
  args.push(...LIBRARY_INPUT_ARGS, "-i", file);
  if (videoPreview) {
    // Thrown before the spawn, so serveRemux answers 500 and frees the slot.
    if (!encoder) throw new Error("preview without an encoder");
    args.push(
      "-map",
      // The picture a direct file's remux picked, else the first that is not
      // an embedded cover (attached_pic), which can come first; that is the
      // stream the stored codec describes.
      videoTrack !== undefined ? `0:${videoTrack}` : "0:V:0",
      "-map",
      `0:a:${audioTrack ?? defaultAudio}?`,
      "-write_tmcd",
      "0",
      "-vf",
      videoPreviewFilter(mode === "preview-hdr"),
      ...previewEncoderArgs(encoder),
      "-pix_fmt",
      "yuv420p",
      "-force_key_frames",
      "expr:gte(t,n_forced*1)",
      "-c:a",
      "aac",
    );
  } else {
    if (videoTrack !== undefined)
      args.push("-map", `0:${videoTrack}`, "-map", `0:a:${audioTrack}`);
    else if (audioTrack !== undefined) args.push("-sn", "-dn");
    args.push("-c", "copy");
    if (mode === "aac") args.push("-c:a", "aac", "-b:a", "384k");
  }
  args.push(
    "-movflags",
    // Delay the header until FFmpeg knows the copied video's keyframe
    // preroll and can put it on the same timeline as re-encoded audio.
    mode === "aac"
      ? "frag_keyframe+delay_moov+default_base_moof"
      : "frag_keyframe+empty_moov+default_base_moof",
    "-f",
    "mp4",
    "pipe:1",
  );

  // A remux can legitimately outlive the one-shot FFmpeg deadline.
  const child = spawnFfmpegChild(args, 0);
  const session: RemuxSession = {
    child,
    clients: new Set([res]),
    releaseSlot,
    ended: false,
    history: [],
    historyBytes: 0,
    joinable: true,
    blocked: new Map(),
  };
  remuxInflight.set(key, session);
  res.on("close", () => detachRemuxClient(key, session, res));

  let sawOutput = false;
  let lastOutputAt = performance.now();
  // Bound periods without output, excluding pauses caused by the client.
  const watchdog = setInterval(() => {
    const now = performance.now();
    if (session.blocked.size === 0) {
      if (now - lastOutputAt >= FFMPEG_REQUEST_TIMEOUT_MS)
        child.kill(FFMPEG_KILL_SIGNAL);
      return;
    }
    lastOutputAt = now;
    for (const [client, blocked] of session.blocked) {
      const pending = client.writableLength;
      if (pending < blocked.pending) blocked.since = now;
      blocked.pending = pending;
      // A player paused in the browser stops reading too, so a reader that
      // has drained nothing for a while is cut off only when it holds others
      // back: a reader of this session that FFmpeg is paused for, or a
      // request waiting for a slot. In the second case every reader is
      // stalled, and the slot frees once each has been cut off in turn.
      if (
        now - blocked.since >= REMUX_READER_TIMEOUT_MS &&
        (session.blocked.size < session.clients.size || slots.waiting > 0)
      ) {
        client.destroy();
        detachRemuxClient(key, session, client);
        break;
      }
    }
  }, 5_000).unref();
  child.stdout!.on("data", (chunk: Buffer) => {
    sawOutput = true;
    lastOutputAt = performance.now();
    broadcastRemuxChunk(key, session, chunk);
  });
  child.on("error", () => {
    finishRemuxClients(session, false);
    endRemuxSession(key, session);
  });
  child.on("close", (code) => {
    clearInterval(watchdog);
    // A copy FFmpeg gave up on before writing anything is tried once more as
    // a preview, which encodes both streams. This catches whatever the codec
    // allowlists let through but the MP4 muxer refuses, such as VP8 in MKV,
    // without listing each container and codec pair up front. Not after a
    // kill: the watchdog or the last client leaving would end the preview the
    // same way.
    if (!videoPreview && !sawOutput && code !== null && code !== 0) {
      const clients = [...session.clients];
      session.clients.clear();
      endRemuxSession(key, session);
      log.warn("remux produced no output, retrying as a preview");
      for (const client of clients)
        if (!client.destroyed && !client.headersSent)
          serveRemux(
            client,
            file,
            start,
            "preview",
            audioTrack,
            videoTrack,
            defaultAudio,
          );
      return;
    }
    finishRemuxClients(session, code === 0 && sawOutput);
    endRemuxSession(key, session);
  });
}

/**
 * Run ffmpeg with `args` and return the entire stdout as the response body once it exits.
 * Buffered (not streamed) so a decode failure yields 500 rather than an empty 200
 * (broken image). Use for single-frame outputs (thumbs, transcoded stills).
 */
function serveBufferedFfmpeg(
  res: http.ServerResponse,
  args: string[],
  contentType: string,
) {
  void (async () => {
    const releaseSlot = await acquireForResponse(videoDecodeSlots, res);
    if (!releaseSlot) return;

    let child: ChildProcess;
    try {
      child = spawnFfmpeg(args, res);
    } catch (e) {
      // spawn() throws synchronously on bad options; the slot is shared with
      // the scan pipeline, so it must not leak here.
      releaseSlot();
      if (!res.headersSent) res.writeHead(500).end();
      log.warn("ffmpeg spawn failed:", e);
      return;
    }
    const chunks: Buffer[] = [];
    child.stdout!.on("data", (c: Buffer) => chunks.push(c));
    child.on("error", () => {
      releaseSlot();
      if (!res.headersSent) res.writeHead(500).end();
    });
    child.on("close", (code) => {
      releaseSlot();
      if (res.writableEnded) return;
      const buf = Buffer.concat(chunks);
      if (code === 0 && buf.length > 0) {
        res.writeHead(200, {
          "Content-Type": contentType,
          "Cache-Control": "max-age=3600",
          "Content-Length": buf.length,
        });
        res.end(buf);
      } else {
        res.writeHead(500).end();
      }
    });
  })();
}

// Frame-preview quality presets. Keys are the only values accepted from the
// ?q= query param (allowlist); anything else falls back to "low".
const FRAME_QUALITY = {
  low: { width: 240, qv: null },
  standard: { width: 480, qv: 4 },
  high: { width: 960, qv: 2 },
} as const;
type FrameQuality = keyof typeof FRAME_QUALITY;

function parseFrameQuality(v: string | null): FrameQuality {
  // Object.hasOwn (not `in`) so prototype members like "toString" don't pass.
  return v !== null && Object.hasOwn(FRAME_QUALITY, v)
    ? (v as FrameQuality)
    : "low";
}

function serveFrame(
  res: http.ServerResponse,
  file: string,
  t: number,
  quality: FrameQuality = "low",
) {
  const { width, qv } = FRAME_QUALITY[quality];
  // Bounded decoder threads: these runs share the decode slots with the scan
  // pipeline, and per-process memory is what those slots are meant to cap.
  const args = ["-v", "error", "-threads", String(DECODE_FFMPEG_THREADS)];
  if (t > 0) args.push("-ss", t.toFixed(3));
  args.push(
    ...LIBRARY_INPUT_ARGS,
    "-i",
    file,
    "-frames:v",
    "1",
    "-vf",
    `scale=${width}:-2`,
  );
  if (qv !== null) args.push("-q:v", String(qv));
  args.push("-f", "mjpeg", "pipe:1");
  serveBufferedFfmpeg(res, args, "image/jpeg");
}

// Size of the waveform image: wide enough for a full-width filmstrip row.
const WAVEFORM_SIZE = "2000x120";

// Draw the whole file's waveform as one PNG: one opaque color on transparent,
// so the renderer can use it as a mask and color it from the theme. Decodes
// the whole file (measured: about a second for an hour of AAC). Square-root
// scale and peak samples keep quiet speech readable at row height.
function serveWaveform(res: http.ServerResponse, file: string) {
  const args = [
    "-v",
    "error",
    "-threads",
    String(DECODE_FFMPEG_THREADS),
    ...LIBRARY_INPUT_ARGS,
    "-i",
    file,
    "-filter_complex",
    `aformat=channel_layouts=mono,showwavespic=s=${WAVEFORM_SIZE}:colors=white:scale=sqrt:filter=peak`,
    "-frames:v",
    "1",
    "-f",
    "image2",
    "-c:v",
    "png",
    "pipe:1",
  ];
  serveBufferedFfmpeg(res, args, "image/png");
}

// Decode a Chromium-unsupported still image (heic/heif/tiff) to JPEG and return it.
function serveTranscodedImage(res: http.ServerResponse, file: string) {
  const args = [
    "-v",
    "error",
    // One thread: a tiled HEIF gets one decoder per tile, each with this many
    // threads (see runFfmpegThumb in media.ts).
    "-threads",
    "1",
    ...LIBRARY_INPUT_ARGS,
    "-i",
    file,
    "-frames:v",
    "1",
    "-q:v",
    "2",
    "-f",
    "mjpeg",
    "pipe:1",
  ];
  serveBufferedFfmpeg(res, args, "image/jpeg");
}

function serveRemux(
  res: http.ServerResponse,
  file: string,
  start: number | null,
  mode: RemuxMode,
  audioTrack?: number,
  videoTrack?: number,
  defaultAudio?: number,
) {
  const key = remuxKey(file, start, mode, audioTrack, videoTrack);
  const existing = remuxInflight.get(key);
  if (existing) {
    attachRemuxClient(key, existing, res);
    return;
  }

  void (async () => {
    const videoPreview = mode === "preview" || mode === "preview-hdr";
    // Every preview starts here, a copy retried as one included, so the
    // encoder is picked here and not by each caller.
    const encoder = videoPreview ? await previewEncoder() : undefined;
    if (res.destroyed || res.writableEnded) return;
    const releaseSlot = await acquireForResponse(
      videoPreview ? videoPreviewSlots : remuxSlots,
      res,
    );
    if (!releaseSlot) return;

    const again = remuxInflight.get(key);
    if (again) {
      releaseSlot();
      attachRemuxClient(key, again, res);
      return;
    }

    try {
      startRemuxSession(
        key,
        file,
        start,
        res,
        releaseSlot,
        mode,
        audioTrack,
        videoTrack,
        defaultAudio,
        encoder,
      );
    } catch (e) {
      // spawn() can throw synchronously; the slot would otherwise never be
      // released (it only reaches the session on success).
      releaseSlot();
      if (!res.headersSent) res.writeHead(500).end();
      log.warn("ffmpeg remux spawn failed:", e);
    }
  })();
}

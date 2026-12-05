// Tags derived from metadata the scan already stored on `files` — resolution,
// duration, codec and orientation, for videos their frame rate and what the
// stored probe output says of the picture (videoMetaTags.ts), and for audio
// files what it says of the sound (audioMetaTags.ts). No media file is re-read: every input is
// stored already, which is what makes the backfill affordable.
//
// The classifier is pure and the applier/backfill are generic over the source,
// so a second derived-tag source only has to supply its own `derive` callback.
import type { DB } from "./db.js";
import { getSetting, setSetting } from "./queries/settings.js";
import { metaKeyOf, upsertTag } from "./tags.js";
import { AUTO_META_SOURCE } from "../../shared/tags.js";
import { audioMetaTagsFor } from "./audioMetaTags.js";
import { videoMetaTagsFor } from "./videoMetaTags.js";
import { codecTagName, durationClass } from "./derivedTagClasses.js";
import { cleanTagName, isUsableTagName } from "../../shared/autoTag.js";
import {
  cameraName,
  lensName,
  parsePhotoExif,
  type PhotoExif,
} from "../../shared/photoInfo.js";

export { AUTO_META_SOURCE };

/**
 * Bump whenever a threshold moves, an alias is added, or the vocabulary changes.
 * The next scan of each workspace re-derives every file; classifications that
 * did not move diff out and cost one indexed read each.
 */
export const AUTO_META_RULESET_VERSION = 5;
export const AUTO_META_VERSION_KEY = "auto_meta_ruleset_version";

export interface DerivedTag {
  namespace: string;
  name: string;
}

export interface AutoMetaInput {
  kind: string;
  width: number | null;
  height: number | null;
  duration: number | null;
  codec: string | null;
  /** files.fps; read for videos only. */
  fps?: number | null;
  /** The stored ffprobe output; read for video and audio files only. */
  raw?: unknown;
  /** A photo's EXIF (files.exif); read for images only. */
  exif?: PhotoExif | null;
}

/** ffprobe reports several spellings per codec; fold them onto one tag name. */
const CODEC_ALIASES: Record<string, string> = {
  h264: "h264",
  avc: "h264",
  avc1: "h264",
  x264: "h264",
  hevc: "hevc",
  h265: "hevc",
  hvc1: "hevc",
  hev1: "hevc",
  av1: "av1",
  av01: "av1",
  "libaom-av1": "av1",
  vp9: "vp9",
  vp8: "vp8",
  mpeg4: "mpeg4",
  msmpeg4v3: "mpeg4",
  div3: "mpeg4",
  mpeg2video: "mpeg2",
  vc1: "vc1",
  wmv3: "vc1",
  prores: "prores",
};

function positive(n: number | null): n is number {
  return n != null && n > 0;
}

/**
 * Resolution class from the LONGER edge, so a 1080x1920 phone video reads as
 * 1080p rather than sd. Thresholds sit ~5% below each nominal height to catch
 * cinemascope crops and slightly-off encodes.
 */
function resolutionClass(width: number, height: number): string {
  const long = Math.max(width, height);
  if (long >= 3600) return "4k";
  if (long >= 1800) return "1080p";
  if (long >= 1200) return "720p";
  return "sd";
}

/** 2% tolerance so a 1998x2000 image is square rather than vertical. */
function orientationClass(width: number, height: number): string {
  const ratio = width / height;
  if (ratio > 1.02) return "horizontal";
  if (ratio < 0.98) return "vertical";
  return "square";
}

/**
 * The full ruleset. Pure: no DB, no filesystem, no clock. Never throws — a
 * category whose inputs are unusable simply produces no tag, so an empty array
 * is a valid result.
 */
export function autoMetaTagsFor(input: AutoMetaInput): DerivedTag[] {
  // Audio has no size; its own rules read the probe output.
  if (input.kind === "audio")
    return audioMetaTagsFor(input.raw ?? null, input.duration);
  const out: DerivedTag[] = [];
  const isVideo = input.kind === "video";
  const size =
    positive(input.width) && positive(input.height)
      ? { w: input.width, h: input.height }
      : null;

  if (size) {
    out.push({ namespace: "res", name: resolutionClass(size.w, size.h) });
  }
  // Videos only: ffprobe reports stills as ~0.04s single-frame streams, and their
  // codec (mjpeg / png / webp) merely restates the file extension.
  if (isVideo && positive(input.duration)) {
    out.push({ namespace: "dur", name: durationClass(input.duration) });
  }
  if (isVideo && input.codec) {
    const name = codecTagName(input.codec, CODEC_ALIASES);
    if (name) out.push({ namespace: "codec", name });
  }
  if (size) {
    out.push({ namespace: "orient", name: orientationClass(size.w, size.h) });
  }
  if (isVideo)
    out.push(...videoMetaTagsFor(input.raw ?? null, input.fps ?? null));
  if (input.kind === "image" && input.exif) {
    for (const [namespace, raw] of [
      ["camera", cameraName(input.exif)],
      ["lens", lensName(input.exif)],
    ] as const) {
      const name = raw === null ? "" : cleanTagName(raw);
      if (isUsableTagName(name)) out.push({ namespace, name });
    }
  }
  return out;
}

/**
 * Replace the whole of `source` for one meta_key with `desired`.
 *
 * Implemented as a diff so the steady state writes nothing: a rescan of an
 * unchanged library becomes one indexed read per file and no WAL growth.
 * Returns true only when meta_tags actually changed. FTS needs no re-sync
 * either way: derived tags are namespaced, which tags_text leaves out.
 *
 * `tagIdOf` lets a batch resolve each tag once (derivedTagIdResolver); the ids
 * it returns must name tags that exist now.
 */
export function applyDerivedTagsByKey(
  db: DB,
  metaKey: string,
  source: string,
  desired: DerivedTag[],
  tagIdOf: (tag: DerivedTag) => number = (tag) =>
    upsertTag(db, tag.namespace, tag.name),
): boolean {
  for (const tag of desired) {
    // The FTS projection indexes namespace = '' only, which is why the backfill
    // can skip re-syncing it. A derived source that emitted an unnamespaced tag
    // would rot tags_text silently, so refuse it here rather than find out via a
    // search that quietly misses rows.
    if (!tag.namespace) {
      throw new Error(`derived tag must be namespaced: ${tag.name}`);
    }
  }
  const wanted = new Set(desired.map(tagIdOf));
  const current = new Set(
    db
      .prepare("SELECT tag_id FROM meta_tags WHERE meta_key = ? AND source = ?")
      .pluck()
      .all(metaKey, source) as number[],
  );
  if (
    wanted.size === current.size &&
    [...wanted].every((id) => current.has(id))
  ) {
    return false;
  }

  db.prepare("DELETE FROM meta_tags WHERE meta_key = ? AND source = ?").run(
    metaKey,
    source,
  );
  const insert = db.prepare(
    "INSERT INTO meta_tags (meta_key, tag_id, source, score) VALUES (?, ?, ?, NULL)",
  );
  for (const tagId of wanted) insert.run(metaKey, tagId, source);
  return true;
}

/**
 * A photo whose EXIF is not read yet (`files.exif` NULL; backfillExif reads it
 * later). Its tags are left as they are rather than derived without EXIF:
 * they are shared by every copy of the photo (one meta_key), and another copy
 * may have read its camera and lens already.
 */
function isUnreadPhoto(input: AutoMetaInput): boolean {
  return input.kind === "image" && input.exif === null;
}

/** File-id convenience wrapper used by the scan pipeline. */
export function applyAutoMetaTags(
  db: DB,
  fileId: number,
  input: AutoMetaInput,
): boolean {
  if (isUnreadPhoto(input)) return false;
  const metaKey = metaKeyOf(db, fileId);
  if (!metaKey) return false;
  return applyDerivedTagsByKey(
    db,
    metaKey,
    AUTO_META_SOURCE,
    autoMetaTagsFor(input),
  );
}

/** Row shape the backfill hands to `derive`: the union of what any source could use. */
export interface DerivedTagRow {
  id: number;
  meta_key: string;
  kind: string;
  rel_path: string;
  width: number | null;
  height: number | null;
  duration: number | null;
  codec: string | null;
  fps: number | null;
  /** The stored ffprobe output (JSON), for video and audio rows only; null otherwise. */
  meta: string | null;
  /** The stored EXIF (JSON), for image rows only; null otherwise. */
  exif: string | null;
}

const BACKFILL_CHUNK = 512;

/**
 * A derived tag's id, each tag resolved once. A library has only a few dozen
 * distinct derived tags, yet upsertTag prepares and runs two statements per
 * call — per tag of every file, that was most of the backfill (#368).
 *
 * Build one per transaction, as autoTag.ts does with tagIdResolver: tags live in
 * the library every workspace shares, so between transactions another
 * workspace's scan may drop one (pruneUnusedTags), and a cached id would then
 * name no tag.
 */
export function derivedTagIdResolver(db: DB): (tag: DerivedTag) => number {
  const ids = new Map<string, number>();
  return ({ namespace, name }) => {
    const key = JSON.stringify([namespace, name]);
    let id = ids.get(key);
    if (id === undefined) {
      id = upsertTag(db, namespace, name);
      ids.set(key, id);
    }
    return id;
  };
}

export function needsAutoMetaBackfill(db: DB): boolean {
  return (
    getSetting(db, AUTO_META_VERSION_KEY) !== String(AUTO_META_RULESET_VERSION)
  );
}

/**
 * Re-derive one source's tags for every alive row, straight from the columns the
 * scan already wrote.
 *
 * Needed because `unchanged` and `moved` files never enter the thumbnail pool —
 * syncFiles leaves their thumb_status alone — so a per-file hook alone would
 * only ever tag files that happened to change.
 *
 * Rows are streamed rather than materialized: a 200k-file library would
 * otherwise put every row in memory on the main process at once. Writes are
 * chunked into transactions, the loop yields to the event loop between chunks,
 * and the version marker is written only after a complete pass — so an
 * interrupted run simply repeats next scan (every already-correct file costing
 * one indexed read and no write).
 *
 * No FTS re-sync: `tags_text` carries only user-owned tags, and a derived source
 * is namespaced by contract, so it cannot change the searchable text.
 */
export async function backfillDerivedTags(
  db: DB,
  opts: {
    source: string;
    versionKey: string;
    version: string;
    /** Null leaves the row's tags as they are. */
    derive: (row: DerivedTagRow) => DerivedTag[] | null;
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
  },
): Promise<number> {
  const { source, versionKey, version, derive, signal, onProgress } = opts;
  // Counted up front rather than derived from the row set: the rows are streamed,
  // so their number is not known until the pass is over — and progress needs a
  // denominator from the first tick.
  const total = (
    db
      .prepare("SELECT COUNT(*) AS n FROM files WHERE deleted_at IS NULL")
      .get() as { n: number }
  ).n;

  const applyChunk = db.transaction((chunk: DerivedTagRow[]) => {
    const tagIdOf = derivedTagIdResolver(db);
    let n = 0;
    for (const row of chunk) {
      const desired = derive(row);
      if (
        desired !== null &&
        applyDerivedTagsByKey(db, row.meta_key, source, desired, tagIdOf)
      )
        n++;
    }
    return n;
  });

  // Keyset paging rather than a single iterate(): better-sqlite3 refuses to write
  // on a connection that has an open cursor ("this database connection is busy
  // executing a query"), and each chunk commits a transaction. Paging by id keeps
  // memory at one chunk while leaving the connection free between pages — which
  // also lets a concurrent tag mutation through during the yield.
  const page = db.prepare(
    `SELECT id, meta_key, kind, rel_path, width, height, duration, codec, fps,
            CASE WHEN kind IN ('video', 'audio') THEN meta END AS meta,
            CASE WHEN kind = 'image' THEN exif END AS exif
       FROM files WHERE deleted_at IS NULL AND id > ? ORDER BY id LIMIT ?`,
  );

  let done = 0;
  let changed = 0;
  let lastId = 0;
  for (;;) {
    if (signal?.aborted) return changed;
    const rows = page.all(lastId, BACKFILL_CHUNK) as DerivedTagRow[];
    if (rows.length === 0) break;
    lastId = rows[rows.length - 1].id;
    changed += applyChunk(rows);
    done += rows.length;
    onProgress?.(done, total);
    // better-sqlite3 is synchronous, so without this the whole pass would block
    // IPC and media serving for its entire duration.
    await new Promise((r) => setImmediate(r));
  }

  if (signal?.aborted) return changed;
  setSetting(db, versionKey, version);
  return changed;
}

/** The auto-meta instance of {@link backfillDerivedTags}. */
export function backfillAutoMetaTags(
  db: DB,
  opts: {
    signal?: AbortSignal;
    onProgress?: (done: number, total: number) => void;
  } = {},
): Promise<number> {
  return backfillDerivedTags(db, {
    source: AUTO_META_SOURCE,
    versionKey: AUTO_META_VERSION_KEY,
    version: String(AUTO_META_RULESET_VERSION),
    derive: (row) => {
      const input = {
        ...row,
        raw: parseProbe(row.meta),
        exif: parsePhotoExif(row.exif),
      };
      return isUnreadPhoto(input) ? null : autoMetaTagsFor(input);
    },
    ...opts,
  });
}

/** The stored probe output, or null when there is none or it is not JSON. */
function parseProbe(meta: string | null): unknown {
  if (meta == null) return null;
  try {
    return JSON.parse(meta) as unknown;
  } catch {
    return null;
  }
}

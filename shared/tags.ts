/**
 * Tag naming contract, shared by both processes — and, further down, the
 * grammar of the search box (tokens, quoting, the `tag:` directive, and
 * alternatives), since the two meet in `tag:` tokens.
 *
 * A tag is `(namespace, name)`. An empty namespace means the tag is the user's
 * own — created by hand, freely renamed, merged and deleted. A non-empty
 * namespace means the tag is owned by a pipeline that rewrites it on every scan
 * (today: the metadata classifier); the user cannot edit those.
 *
 * The two forms are joined by a colon for display and for filter values:
 * `beach` for a manual tag, `res:4k` for a namespaced one.
 */
import {
  HAS_BOOKMARK_VALUE,
  HAS_NOTE_VALUE,
  HAS_SEARCH_PREFIX,
  NOTE_SEARCH_PREFIX,
  isHasBookmarkToken,
  isHasNoteToken,
  noteSearchKey,
  parseNoteSearchToken,
} from "./noteSearch.js";

/** `meta_tags.source` written by the metadata classifier. */
export const AUTO_META_SOURCE = "auto-meta";

/**
 * Namespaces the metadata classifier emits, in the order the tag management
 * screen groups them. This is a presentation ordering hint and the v1 ruleset's
 * own vocabulary — never a matching rule. Namespaces are an open set: code that
 * decides tag *identity* resolves against the `tags` table instead (see
 * queries/files.ts).
 */
export const AUTO_META_NAMESPACES = [
  "res",
  "dur",
  "codec",
  "orient",
  // A video's picture (#709). Their values are numbers or `yes`, so they are
  // searched with their namespace (`tag:fps:60`), never bare.
  "fps",
  "vfr",
  "bit",
  "gamma",
  "audio_quality",
  "audio_ch",
  "audio_tempo",
  "audio_bpm",
  "audio_key",
  "audio_camelot",
  "audio_genre",
  // A photo's EXIF (#701). Open sets, like audio_genre: searched with their
  // namespace (`tag:camera:…`), never bare.
  "camera",
  "lens",
] as const;
export type AutoMetaNamespace = (typeof AUTO_META_NAMESPACES)[number];

/**
 * The generated namespaces a bare `tag:` value searches (`tag:long`,
 * `tag:h264`, not `tag:dur:long`). Their values are technical names nobody
 * gives a tag of their own. Every other generated namespace (the `audio_`
 * ones, #468) is searched with its namespace only (`tag:audio_tempo:fast`):
 * its values are everyday words (`slow`, `stereo`) or whatever a file's own
 * tags say (`jazz`), which can be the name of a manual tag too.
 */
export const BARE_SEARCH_NAMESPACES: readonly string[] = [
  "res",
  "dur",
  "codec",
  "orient",
];

/**
 * The closed value sets of the bare-searched classifier namespaces, declared
 * once so a bare value can be traced back to its category. `codec` is
 * deliberately absent: its values come from ffprobe and form an open set.
 *
 * These sets must stay disjoint — that is what lets the search box accept
 * `tag:long` instead of `tag:dur:long`. A ruleset test asserts both that they
 * do not overlap and that the classifier emits nothing outside them.
 */
export const AUTO_META_VALUES: Readonly<Record<string, readonly string[]>> = {
  res: ["4k", "1080p", "720p", "sd"],
  dur: ["short", "medium", "long"],
  orient: ["horizontal", "vertical", "square"],
};

/**
 * Every generated namespace whose values are a closed set, with its values:
 * the bare-searched ones above, the video ones that are (#709), and the
 * `audio_` ones (#468). Completion
 * offers each of them even before any file carries it.
 */
export const CLOSED_TAG_VALUES: Readonly<Record<string, readonly string[]>> = {
  ...AUTO_META_VALUES,
  vfr: ["yes"],
  gamma: ["hlg", "pq"],
  audio_quality: ["lossless", "lossy", "hires"],
  audio_ch: ["mono", "stereo", "surround"],
  audio_tempo: ["slow", "moderate", "fast"],
};

/**
 * Which category a bare generated value belongs to, or null when it is a codec
 * (open set) or simply unknown. Presentation only — matching resolves against
 * the `tags` table.
 */
export function namespaceOfAutoMetaValue(value: string): string | null {
  const lower = value.toLowerCase();
  for (const [namespace, values] of Object.entries(AUTO_META_VALUES)) {
    if (values.includes(lower)) return namespace;
  }
  return null;
}

/**
 * Cap on tags returned by tags_list_all. Shared so the renderer's "showing top
 * N" notice always matches the actual server-side cut-off.
 */
export const MAX_TAG_LIST = 2000;

/**
 * Cap on a tag name the user *creates* — by typing one in, or by renaming into
 * one. Shared so the input that takes the name refuses it at the same length the
 * IPC layer does, instead of letting a validation error surface as a toast.
 */
export const MAX_TAG_NAME = 64;

/**
 * Cap on a tag name that merely *addresses* a tag which already exists (rename's
 * source, merge's operands, delete's list).
 *
 * Deliberately far looser than MAX_TAG_NAME: names created before that cap
 * existed are still in people's databases, and validating a reference at the
 * creation limit would make exactly those tags impossible to rename, merge or
 * delete — the operations that exist to clean them up. A ceiling remains only so
 * an unbounded string never reaches a query.
 */
export const MAX_TAG_REF_NAME = 1024;

/**
 * Cap on the files one bulk edit may touch, shared by every channel that takes
 * a selection (`files_bulk_tag`, `files_bulk_meta`,
 * `collection_set_membership`).
 *
 * It is what "select everything the list has loaded" can reach: the renderer
 * only ever selects rows it has, and a long enough scroll can hold tens of
 * thousands. Each file costs at least one write inside one transaction, so the
 * ceiling is there to keep a single call from parking the main process, not
 * because a larger edit is meaningless — the UI refuses past it and says so.
 */
export const MAX_BULK_FILES = 5000;

/**
 * Cap on the tag names one bulk tag edit may carry — the other side of the
 * cross product. Names resolve to tag ids once per call, but every
 * (file, name) pair is still a statement. Additions and removals share the
 * budget: what costs is how many names the edit carries, either way.
 */
export const MAX_BULK_TAG_NAMES = 32;

/**
 * Sources whose tags a list row neither carries nor draws — `attachTags` leaves
 * them out of FileRow, and the chip row filters again for rows that arrive from
 * a cache patch or a fixture. The detail view is unaffected and still shows
 * everything.
 *
 * Keyed by source rather than by namespace on purpose: the reason to hide is
 * "this source emits several low-information tags per file", not "this tag is
 * namespaced". A future source emitting a handful of meaningful tags shows up
 * unless it is added here deliberately.
 */
export const LIST_HIDDEN_SOURCES: readonly string[] = [AUTO_META_SOURCE];

export function isAutoMetaNamespace(ns: string): ns is AutoMetaNamespace {
  return (AUTO_META_NAMESPACES as readonly string[]).includes(ns);
}

/** Display and filter form: `beach` for a manual tag, `res:4k` for a namespaced one. */
export function qualifiedTagName(namespace: string, name: string): string {
  return namespace ? `${namespace}:${name}` : name;
}

/**
 * Inverse of {@link qualifiedTagName} — **for presentation only**.
 *
 * Used to label a `SearchQuery.tags[]` string that has no TagInfo behind it. It
 * splits only on a known auto-meta prefix, so a manual tag literally named
 * `todo:later` round-trips unchanged. A miss costs a label and nothing else:
 * matching never goes through here, it resolves against the `tags` table.
 */
export function parseQualifiedTagName(raw: string): {
  namespace: string;
  name: string;
} {
  const i = raw.indexOf(":");
  if (i <= 0 || i === raw.length - 1) return { namespace: "", name: raw };
  const namespace = raw.slice(0, i);
  return isAutoMetaNamespace(namespace)
    ? { namespace, name: raw.slice(i + 1) }
    : { namespace: "", name: raw };
}

const TIDY_ASCII = /^[!-~](?:[ -~]*[!-~])?$/;
/** What tidyTagName would change, composition aside. */
const UNTIDY = /[^\S ]|[\p{Cc}\p{Cf}]|^ | $| {2}/u;

/**
 * `text` cut to at most `max` UTF-16 units (what MAX_TAG_NAME and the IPC
 * schemas count), never through a surrogate pair. Linear in `max`.
 */
export function cutText(text: string, max: number): string {
  if (text.length <= max) return text;
  const last = text.charCodeAt(max - 1);
  // A high surrogate last is half a pair: leave it out with its partner.
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

/**
 * The form tag names are compared in (tagIdentityKey), and the one auto
 * tagging stores them in (cleanTagName, which also cuts to length): composed
 * (NFC), each run of whitespace one space, control and format characters gone
 * — a file name can carry zero-width or bidi marks, which would make tags
 * that look identical and are not — and trimmed.
 */
export function tidyTagName(raw: string): string {
  // Most names are tidy already, and tag_key runs this over every row a tag
  // query reads: those skip the replaces. Printable ASCII with single inner
  // spaces is left as it is (NFC does not change ASCII); any other name with
  // no whitespace but single spaces, no control or format character and no
  // space at either end only needs composing.
  if (TIDY_ASCII.test(raw) && !raw.includes("  ")) return raw;
  if (!UNTIDY.test(raw)) return raw.normalize("NFC");
  return (
    raw
      // Format characters first: JS counts U+FEFF as whitespace, and it must
      // vanish rather than become a space. Then whitespace, ahead of the
      // control characters: a tab or a newline is one too, and must become a
      // space rather than vanish.
      .replace(/\p{Cf}/gu, "")
      .replace(/\s+/g, " ")
      .replace(/\p{Cc}/gu, "")
      // Composed once nothing is left between a letter and its marks:
      // `e\u200b\u0301` is `é`. Collapsed again afterwards, since removing a
      // character can leave two spaces side by side.
      .normalize("NFC")
      .replace(/ {2,}/g, " ")
      .trim()
  );
}

/**
 * The key two tag names are compared on to decide whether they are one tag:
 * the name tidied (tidyTagName) and case aside, over all of Unicode — `Trip`
 * and `trip` are one tag, and so are `Été` and `été`, `New  Name` and
 * `New Name`, an `é` written as one character or as `e` and its accent, and a
 * name with or without an invisible control or format character. Auto tagging
 * stores names tidied while a name typed by hand is kept as typed, so without
 * the tidying the two would make one name two tags. Every path that matches a
 * name to a tag already there goes through this, so none of them can call one
 * tag two; SQL reaches it as `tag_key` (see db.ts). The paths are listed in
 * docs/data-model.md.
 *
 * The `tags` table itself still tells spellings apart: a library from before
 * this rule may hold `Trip` and `trip` side by side. They stay as they are; a
 * name that means both resolves to the one spelled exactly so, else the older
 * (see findManualTag), and the tag screen can merge them.
 */
export function tagIdentityKey(name: string): string {
  return tidyTagName(name).toLowerCase();
}

/** Rename / merge / delete are allowed on user-owned tags only. */
export function isEditableTag(namespace: string): boolean {
  return namespace === "";
}

/**
 * The one search-box directive that targets a tag exactly instead of searching
 * text: `tag:beach` for a user's own tag, `tag:4k` / `tag:res:4k` for a
 * generated one.
 *
 * One prefix for both, not one each. The user does not think of "my tags" and
 * "the scanner's tags" as separate things to search, and a second prefix bought
 * nothing but two vocabularies to keep straight — in the code as much as in the
 * head of whoever is typing.
 *
 * It has to exist because generated tags are deliberately kept out of the
 * full-text index (with a trigram tokenizer, indexing `dur:long` would make a
 * plain search for "long" return every long video), so this is the only route to
 * them; and because clicking a tag has to put the condition *in the search box*
 * without the exact match degrading into a substring search over file names.
 */
export const TAG_SEARCH_PREFIX = "tag";

/** Prefixes a manual tag name may not claim: the namespaces plus the directive. */
export const RESERVED_TAG_PREFIXES: readonly string[] = [
  ...AUTO_META_NAMESPACES,
  TAG_SEARCH_PREFIX,
];

/**
 * Extract the value of a `tag:` search token, or null when the token is ordinary
 * free text. `tag:` with nothing after it is ordinary text too.
 */
export function parseTagSearchToken(token: string): string | null {
  const head = `${TAG_SEARCH_PREFIX}:`;
  if (!token.toLowerCase().startsWith(head)) return null;
  const value = token.slice(head.length).trim();
  return value || null;
}

/**
 * A `tag:` directive's value folded by tagIdentityKey, the fold the SQL that
 * finally resolves the tag uses (the key {@link parseSearchDirective} gives a
 * tag); null for anything else.
 */
export function tagSearchKey(token: string): string | null {
  const value = parseTagSearchToken(token);
  return value === null ? null : tagIdentityKey(value);
}

/**
 * The search-box directive for a content hash (#302): `hash:3fa9c1d2` finds the
 * files whose content hash starts with it, such as the copies of a duplicate
 * group. Hashes are hex; anything else after the prefix, or fewer than
 * {@link MIN_HASH_SEARCH_LENGTH} characters, leaves the token ordinary text.
 */
export const HASH_SEARCH_PREFIX = "hash";
export const MIN_HASH_SEARCH_LENGTH = 4;
/** sha256 in hex: no hash is longer, so a longer value can match nothing. */
const MAX_HASH_SEARCH_LENGTH = 64;

/** The hash prefix of a `hash:` token, lower-cased as the scan writes hashes,
 *  or null when the token is ordinary text. */
export function parseHashSearchToken(token: string): string | null {
  const head = `${HASH_SEARCH_PREFIX}:`;
  if (!token.toLowerCase().startsWith(head)) return null;
  const value = token.slice(head.length).trim().toLowerCase();
  if (value.length < MIN_HASH_SEARCH_LENGTH) return null;
  if (value.length > MAX_HASH_SEARCH_LENGTH) return null;
  return /^[0-9a-f]+$/.test(value) ? value : null;
}

/** The search-box token that finds the files with this content hash. */
export function hashSearchToken(hash: string): string {
  return `${HASH_SEARCH_PREFIX}:${hash.toLowerCase()}`;
}

/**
 * The search-box directive for a file extension (#522): `ext:mp4` matches the
 * files whose `ext` is exactly `mp4`, in any case and with or without the dot.
 * Exact, unlike free text: `mp4` would also match `mp4_backup/clip.mov`, and
 * could not tell `.mp4` from `.m4v`.
 */
export const EXT_SEARCH_PREFIX = "ext";

/** The extension of an `ext:` token, lower-cased without its dot, or null when
 *  the token is ordinary text. */
export function parseExtSearchToken(token: string): string | null {
  const head = `${EXT_SEARCH_PREFIX}:`;
  if (!token.toLowerCase().startsWith(head)) return null;
  const value = token
    .slice(head.length)
    .trim()
    .toLowerCase()
    .replace(/^\./, "");
  return value || null;
}

/**
 * The search-box directive for a rating (#525): `rating:>=4`, `rating:<2`, or
 * `rating:3` for exactly 3. A file without a rating counts as 0, as the
 * rating filter's `ratingMin` does. A value other than a whole number from 0
 * to 5, or a comparison other than `>`, `>=`, `<` and `<=`, leaves the token
 * ordinary text.
 */
export const RATING_SEARCH_PREFIX = "rating";

export interface RatingSearch {
  /** The SQL comparison; `=` when the token has none. */
  op: ">" | ">=" | "<" | "<=" | "=";
  value: number;
}

/** The comparison of a `rating:` token, or null when the token is ordinary
 *  text. */
export function parseRatingSearchToken(token: string): RatingSearch | null {
  const head = `${RATING_SEARCH_PREFIX}:`;
  if (!token.toLowerCase().startsWith(head)) return null;
  const m = /^(>=|<=|>|<)?([0-5])$/.exec(token.slice(head.length).trim());
  if (!m) return null;
  return { op: (m[1] ?? "=") as RatingSearch["op"], value: Number(m[2]) };
}

/** A `rating:` comparison as the token writes it: `>=4`, or `3` for equality. */
export function ratingSearchText({ op, value }: RatingSearch): string {
  return `${op === "=" ? "" : op}${value}`;
}

/**
 * The search-box directive for favorites (#525): `is:fav`. `fav` is the only
 * value `is:` takes; any other leaves the token ordinary text.
 */
export const IS_SEARCH_PREFIX = "is";
export const FAVORITE_SEARCH_VALUE = "fav";

/** True for an `is:fav` token, in any case. */
export function isFavoriteSearchToken(token: string): boolean {
  const head = `${IS_SEARCH_PREFIX}:`;
  if (!token.toLowerCase().startsWith(head)) return false;
  return (
    token.slice(head.length).trim().toLowerCase() === FAVORITE_SEARCH_VALUE
  );
}

/**
 * The search-box directives that compare a number (#524): `size:>1gb`,
 * `duration:<30s`, `width:>=3840`, `height:1080`, and an audio file's
 * `samplerate:>=96khz`, `bitdepth:24`, `channels:2` and `bitrate:>=320`
 * (#961). The full words, not `dur:` or `res:`, which are tag namespaces
 * (`tag:dur:long`).
 */
export const NUMERIC_SEARCH_FIELDS = [
  "size",
  "duration",
  "width",
  "height",
  "samplerate",
  "bitdepth",
  "channels",
  "bitrate",
] as const;
export type NumericSearchField = (typeof NUMERIC_SEARCH_FIELDS)[number];
export type NumericSearchOp = ">" | ">=" | "<" | "<=" | "=";

export interface NumericSearch {
  field: NumericSearchField;
  op: NumericSearchOp;
  /**
   * Bytes for `size`, seconds for `duration`, pixels for width and height,
   * Hz for `samplerate`, kbps for `bitrate`, and bits and channels as counted.
   */
  value: number;
  /** The comparison and value as typed, lower-cased: `>1gb`. */
  text: string;
}

/** Binary, as formatSize shows sizes: 1 kb = 1024 bytes. */
const SIZE_UNITS: Record<string, number> = {
  b: 1,
  kb: 1024,
  mb: 1024 ** 2,
  gb: 1024 ** 3,
  tb: 1024 ** 4,
};
const DURATION_UNITS: Record<string, number> = { s: 1, m: 60, h: 3600 };
const SAMPLE_RATE_UNITS: Record<string, number> = { hz: 1, khz: 1000 };
const BITRATE_UNITS: Record<string, number> = { kbps: 1 };

/** The units each field with units takes; the others take a whole number. */
const NUMERIC_UNITS: Partial<
  Record<NumericSearchField, Record<string, number>>
> = {
  size: SIZE_UNITS,
  duration: DURATION_UNITS,
  samplerate: SAMPLE_RATE_UNITS,
  bitrate: BITRATE_UNITS,
};

function parseNumericValue(
  field: NumericSearchField,
  value: string,
): number | null {
  const units = NUMERIC_UNITS[field];
  if (!units) return /^\d+$/.test(value) ? Number(value) : null;
  if (field === "duration") {
    const clock = /^(?:(\d+):)?(\d+):([0-5]\d)$/.exec(value);
    if (clock) {
      const [, h, m, s] = clock;
      // `hh:mm:ss` caps the minutes; `mm:ss` lets them run past an hour.
      if (h !== undefined && Number(m) > 59) return null;
      return Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s);
    }
  }
  const m = /^(\d+(?:\.\d+)?)([a-z]*)$/.exec(value);
  if (!m) return null;
  // No unit is the column's own: bytes, seconds, Hz or kbps.
  if (m[2] && !Object.hasOwn(units, m[2])) return null;
  const n = Number(m[1]) * (m[2] ? units[m[2]] : 1);
  // A sample rate is whole hertz: 22.05khz is 22050, not 22050.000000000004.
  return field === "samplerate" ? Math.round(n) : n;
}

/** The comparison of a numeric directive token (NUMERIC_SEARCH_FIELDS), or
 *  null when the token is ordinary text (an unknown unit, no number). */
export function parseNumericSearchToken(token: string): NumericSearch | null {
  const lower = token.toLowerCase();
  const field = NUMERIC_SEARCH_FIELDS.find((f) => lower.startsWith(`${f}:`));
  if (!field) return null;
  const text = lower.slice(field.length + 1).trim();
  const m = /^(>=|<=|>|<)?(.+)$/.exec(text);
  if (!m) return null;
  const value = parseNumericValue(field, m[2]);
  if (value === null) return null;
  return { field, op: (m[1] ?? "=") as NumericSearchOp, value, text };
}

/**
 * A leading `-` excludes what the rest of the token matches (#523):
 * `-tag:screenshot`, `-ext:gif`, `-draft`. A lone `-` is ordinary text.
 */
export const SEARCH_NOT = "-";

/**
 * How the tokenizer marks a token whose leading `-` was typed inside quotes
 * (`"-intro"`): that dash is text, not a negation. The backslash is the same
 * escape `\|` is for alternatives; {@link joinSearchTokens} writes it back as
 * the quotes.
 */
const LITERAL_DASH = `\\${SEARCH_NOT}`;

/**
 * A token taken apart into whether it is negated and the token it negates —
 * the directive or free text that is then read as usual. A quoted leading dash
 * (see LITERAL_DASH) is text, so the body keeps it and the token is not
 * negated.
 */
export function parseNegatedSearchToken(token: string): {
  negated: boolean;
  body: string;
} {
  if (token.startsWith(LITERAL_DASH))
    return { negated: false, body: token.slice(1) };
  if (token.startsWith(SEARCH_NOT) && token.length > SEARCH_NOT.length)
    return { negated: true, body: token.slice(SEARCH_NOT.length) };
  return { negated: false, body: token };
}

/**
 * A search-box directive, read once (#666): which kind it is, what its chip
 * shows (`prefix:value`), and the key two directives are compared on. Every
 * place that tells directives apart reads this rather than chaining the
 * parsers above. A new kind is added here and to DIRECTIVE_PREFIXES, then to
 * directiveCondition (SQL, main) and directiveLabel (renderer), whose switches
 * do not compile without it.
 */
export type SearchDirective =
  | ({ kind: "tag" } & DirectiveText)
  | ({ kind: "hash" } & DirectiveText)
  | ({ kind: "ext" } & DirectiveText)
  | ({ kind: "numeric"; num: NumericSearch } & DirectiveText)
  | ({ kind: "rating"; rating: RatingSearch } & DirectiveText)
  | ({ kind: "favorite" } & DirectiveText)
  | ({ kind: "note" } & DirectiveText)
  | ({ kind: "hasNote" } & DirectiveText)
  | ({ kind: "hasBookmark" } & DirectiveText);

interface DirectiveText {
  /** What the chip shows before the colon. */
  prefix: string;
  /** What the chip shows after it. */
  value: string;
  /** What two directives are compared on (see searchDirectiveKey). */
  key: string;
}

/** The prefixes each kind is typed with. A Record, so a new kind without its
 *  prefixes does not compile: left out of the space folding, `x: 3` would
 *  quietly become a search for the text. */
const DIRECTIVE_PREFIXES: Record<SearchDirective["kind"], readonly string[]> = {
  tag: [TAG_SEARCH_PREFIX],
  hash: [HASH_SEARCH_PREFIX],
  ext: [EXT_SEARCH_PREFIX],
  numeric: NUMERIC_SEARCH_FIELDS,
  rating: [RATING_SEARCH_PREFIX],
  favorite: [IS_SEARCH_PREFIX],
  note: [NOTE_SEARCH_PREFIX],
  hasNote: [HAS_SEARCH_PREFIX],
  hasBookmark: [HAS_SEARCH_PREFIX],
};

/** The prefixes, with their colon, a space after the colon is folded for. */
export const SEARCH_DIRECTIVE_PREFIXES: readonly string[] = [
  ...new Set(
    Object.values(DIRECTIVE_PREFIXES)
      .flat()
      .map((prefix) => `${prefix}:`),
  ),
];

/**
 * The directive a token (without a leading `-`) is, or null for free text.
 * Each key is folded the way the SQL reads the value: a looser fold would
 * silently drop a condition the user typed. The prefix keeps `tag:3fa9` and
 * `hash:3fa9` apart.
 */
export function parseSearchDirective(token: string): SearchDirective | null {
  const hash = parseHashSearchToken(token);
  if (hash !== null) {
    const key = `${HASH_SEARCH_PREFIX}:${hash}`;
    return { kind: "hash", prefix: HASH_SEARCH_PREFIX, value: hash, key };
  }
  const ext = parseExtSearchToken(token);
  if (ext !== null) {
    const key = `${EXT_SEARCH_PREFIX}:${ext}`;
    return { kind: "ext", prefix: EXT_SEARCH_PREFIX, value: ext, key };
  }
  const num = parseNumericSearchToken(token);
  if (num !== null) {
    // On the value the SQL compares, so `size:>1gb` repeats `size:>1024mb`.
    const key = `${num.field}:${num.op}${num.value}`;
    return { kind: "numeric", prefix: num.field, value: num.text, key, num };
  }
  const rating = parseRatingSearchToken(token);
  if (rating !== null) {
    const value = ratingSearchText(rating);
    const key = `${RATING_SEARCH_PREFIX}:${value}`;
    return { kind: "rating", prefix: RATING_SEARCH_PREFIX, value, key, rating };
  }
  if (isFavoriteSearchToken(token)) {
    const key = `${IS_SEARCH_PREFIX}:${FAVORITE_SEARCH_VALUE}`;
    return {
      kind: "favorite",
      prefix: IS_SEARCH_PREFIX,
      value: FAVORITE_SEARCH_VALUE,
      key,
    };
  }
  if (isHasNoteToken(token)) {
    const key = `${HAS_SEARCH_PREFIX}:${HAS_NOTE_VALUE}`;
    return {
      kind: "hasNote",
      prefix: HAS_SEARCH_PREFIX,
      value: HAS_NOTE_VALUE,
      key,
    };
  }
  if (isHasBookmarkToken(token)) {
    const key = `${HAS_SEARCH_PREFIX}:${HAS_BOOKMARK_VALUE}`;
    return {
      kind: "hasBookmark",
      prefix: HAS_SEARCH_PREFIX,
      value: HAS_BOOKMARK_VALUE,
      key,
    };
  }
  const note = parseNoteSearchToken(token);
  if (note !== null) {
    // Folded as note_match compares, so `note:École` repeats `note:école`.
    const key = `${NOTE_SEARCH_PREFIX}:${noteSearchKey(note)}`;
    return { kind: "note", prefix: NOTE_SEARCH_PREFIX, value: note, key };
  }
  const tag = parseTagSearchToken(token);
  if (tag !== null) {
    const key = `${TAG_SEARCH_PREFIX}:${tagSearchKey(token)}`;
    return { kind: "tag", prefix: TAG_SEARCH_PREFIX, value: tag, key };
  }
  return null;
}

/** True for a token the search box shows as a chip: a directive, negated or
 *  not, rather than free text. */
export function isSearchDirective(token: string): boolean {
  return parseSearchDirective(parseNegatedSearchToken(token).body) !== null;
}

/**
 * The key two directives are compared on when deciding whether they are the
 * same condition — null for ordinary free text.
 *
 * Both routes into the query (typing one, clicking a tag) go through here, so
 * neither can append a condition the other would have called a repeat. See
 * parseSearchDirective for how each kind is folded.
 */
export function searchDirectiveKey(token: string): string | null {
  const { negated, body } = parseNegatedSearchToken(token);
  const key = parseSearchDirective(body)?.key ?? null;
  // `tag:x` and `-tag:x` are opposite conditions, never repeats of each other.
  return key !== null && negated ? `${SEARCH_NOT}${key}` : key;
}

function needsQuoting(value: string): boolean {
  return /[\s"]/.test(value);
}

/**
 * The search-box token that reproduces this tag as an exact filter.
 *
 * A tag of a bare-searched namespace (BARE_SEARCH_NAMESPACES) carries its
 * **bare** value (`tag:long`, not `tag:dur:long`): the category vocabularies
 * are disjoint, so the value alone identifies the category, and it is far
 * easier to read and type. The qualified form stays accepted on input for the
 * rare case where a manual tag shares the name — a bare value matches both,
 * which is usually what was wanted anyway. A tag of any other generated
 * namespace keeps its namespace (`tag:audio_genre:jazz`), since a bare value
 * does not search it.
 *
 * Values containing whitespace or a quote are quoted, doubling any inner quote —
 * the same convention {@link splitSearchTokens} reads back.
 */
export function tagSearchToken(name: string, namespace = ""): string {
  const value =
    namespace && !BARE_SEARCH_NAMESPACES.includes(namespace)
      ? qualifiedTagName(namespace, name)
      : name;
  const body = needsQuoting(value) ? `"${value.replace(/"/g, '""')}"` : value;
  return `${TAG_SEARCH_PREFIX}:${body}`;
}

/**
 * Fold a directive typed with a space after the colon (`tag: beach`,
 * `hash: 3fa9c1d2`) back into one token.
 *
 * A bare `tag:` is never a useful search term on its own, and leaving the value
 * behind as free text would quietly give the substring match over file names
 * that the directive exists to avoid — the one failure the user cannot see.
 */
function foldSpacedDirectives(tokens: string[]): string[] {
  // A directive typed after an abandoned `note: ` is a condition of its own,
  // not the value: `note: tag:beach` must not search notes for "tag:beach".
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const { body } = parseNegatedSearchToken(tokens[i]);
    if (
      SEARCH_DIRECTIVE_PREFIXES.includes(body.toLowerCase()) &&
      i + 1 < tokens.length &&
      !isSearchDirective(tokens[i + 1])
    ) {
      // A quoted leading dash is marked for a token of its own (LITERAL_DASH);
      // inside a directive's value it is plain text.
      const value = tokens[i + 1];
      out.push(
        tokens[i] + (value.startsWith(LITERAL_DASH) ? value.slice(1) : value),
      );
      i++;
      continue;
    }
    out.push(tokens[i]);
  }
  return out;
}

/**
 * Split a search-box query into tokens on whitespace, keeping `"quoted phrases"`
 * together so a tag name with spaces survives as one token. `""` inside a quoted
 * run is a literal quote. An unterminated quote simply runs to the end.
 *
 * This is the one tokenizer both processes read a query through, so the space
 * tolerance in {@link foldSpacedDirectives} applies to the chips the search box
 * draws and to the SQL it produces alike — they can never disagree about what a
 * query means.
 */
export function splitSearchTokens(q: string): string[] {
  const out: string[] = [];
  let buf = "";
  let quoted = false;
  // Whether the token's first character is a `-` typed inside quotes, which
  // is text rather than a negation (see LITERAL_DASH).
  let literalDash = false;
  // Whether the token has anything but whitespace yet. A flag rather than a
  // trim of `buf` at each character, which made a long token quadratic.
  let hasText = false;
  const push = () => {
    const token = buf.trim();
    if (token) out.push(literalDash ? `\\${token}` : token);
    buf = "";
    literalDash = false;
    hasText = false;
  };
  for (let i = 0; i < q.length; i++) {
    const c = q[i];
    if (c === '"') {
      if (quoted && q[i + 1] === '"') {
        buf += '"';
        hasText = true;
        i++;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    const space = /\s/.test(c);
    if (!quoted && space) {
      push();
      continue;
    }
    if (c === SEARCH_NOT && quoted && !hasText) literalDash = true;
    buf += c;
    if (!space) hasText = true;
  }
  push();
  return foldSpacedDirectives(out);
}

/**
 * Whether the query ends inside an unterminated quoted run — i.e. the user is
 * still typing a phrase. The search box uses this to leave a token alone until
 * it is really closed, so a space typed inside `tag:"beach ` is not mistaken for
 * a token boundary. Mirrors the quote handling in {@link splitSearchTokens}.
 */
export function hasOpenQuote(q: string): boolean {
  let quoted = false;
  for (let i = 0; i < q.length; i++) {
    if (q[i] !== '"') continue;
    if (quoted && q[i + 1] === '"') {
      i++;
      continue;
    }
    quoted = !quoted;
  }
  return quoted;
}

/** Inverse of {@link splitSearchTokens}: re-quote what needs it and join. */
export function joinSearchTokens(tokens: string[]): string {
  const quote = (text: string) => `"${text.replace(/"/g, '""')}"`;
  return tokens
    .map((token) => {
      if (token.startsWith(LITERAL_DASH)) return quote(token.slice(1));
      const { negated, body } = parseNegatedSearchToken(token);
      const not = negated ? SEARCH_NOT : "";
      // A directive quotes only its value, so the prefix stays readable, and
      // a negation keeps its `-` outside the quotes, where it means "not".
      const value = parseTagSearchToken(body);
      if (value !== null) return not + tagSearchToken(value);
      const note = parseNoteSearchToken(body);
      if (note !== null && needsQuoting(note)) {
        return `${not}${NOTE_SEARCH_PREFIX}:${quote(note)}`;
      }
      return not + (needsQuoting(body) ? quote(body) : body);
    })
    .join(" ");
}

/**
 * Separates alternatives inside one free-text token: `yoga|ヨガ` matches a file
 * that contains either. It lives inside the token — rather than as an `OR`
 * between tokens — so the rule stays one sentence: tokens are ANDed, the
 * alternatives of a token are ORed, and a token is still one condition.
 *
 * A file name can contain the character itself, so `\|` is a literal one:
 * `a\|b` searches for the text "a|b".
 */
const SEARCH_OR = "|";
const ESCAPED_OR = `\\${SEARCH_OR}`;
/** Splits on separators that are not escaped. */
const UNESCAPED_OR = /(?<!\\)\|/;

/** Alternatives one token may carry; the rest are dropped. */
export const MAX_SEARCH_ALTERNATIVES = 64;

/** Longest search text (`SearchQuery.q`) the IPC takes. */
export const MAX_SEARCH_TEXT = 4096;

/**
 * Conditions one search reads: the tokens of its text, and the entries of its
 * `tags`. Each one is resolved and tested on its own, on the one query worker
 * every list shares, so the query layer drops the tokens past it and the IPC
 * refuses more tags.
 */
export const MAX_SEARCH_TOKENS = 64;

/**
 * What a free-text token (not a `tag:` directive) searches for: its
 * alternatives when it has several, otherwise the one text — with `\|` turned
 * back into `|` either way. A separator with nothing on one side is not a
 * separator: `yoga|` is searched as typed.
 *
 * The one place that reads this syntax; the query layer only ever sees terms.
 */
export function searchTokenTerms(token: string): string[] {
  const literal = (text: string) => text.split(ESCAPED_OR).join(SEARCH_OR);
  if (!token.includes(SEARCH_OR)) return [token];
  const parts = token
    .split(UNESCAPED_OR)
    .map((part) => literal(part).trim())
    .filter(Boolean);
  return parts.length >= 2
    ? parts.slice(0, MAX_SEARCH_ALTERNATIVES)
    : [literal(token)];
}

/**
 * The search-box token that matches any of `terms`, quoted where it needs to
 * be. Terms are deduplicated without regard to case, as the search itself is.
 */
export function anyOfSearchToken(terms: readonly string[]): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const raw of terms) {
    // A trailing backslash would escape the separator that follows the term.
    const term = raw.replace(/\s+/g, " ").trim().replace(/\\+$/, "");
    const key = term.toLowerCase();
    if (!term || seen.has(key)) continue;
    seen.add(key);
    // A separator inside a term is part of the term, not another alternative.
    parts.push(term.split(SEARCH_OR).join(ESCAPED_OR));
  }
  const token = parts.slice(0, MAX_SEARCH_ALTERNATIVES).join(SEARCH_OR);
  // A first term starting with `-` is text: marked so it is written quoted
  // rather than read back as an exclusion.
  return joinSearchTokens([
    token.startsWith(SEARCH_NOT) ? `\\${token}` : token,
  ]);
}

/**
 * The reserved prefix a would-be manual tag name impersonates, or null when it
 * claims none. Returned rather than just tested so the rejection message can
 * name the prefix without re-deriving it — `parseQualifiedTagName()` cannot,
 * since it only splits on an auto-meta namespace and reads `meta:foo` as a
 * plain name.
 *
 * The reserved set is a parameter rather than a hardcoded list so widening it
 * (a second derived-tag source, user-defined namespaces) stays a one-liner.
 */
export function reservedTagPrefix(
  name: string,
  reserved: readonly string[] = RESERVED_TAG_PREFIXES,
): string | null {
  // Tidied, as the name is compared (tagIdentityKey): `res\u200b:4k` would
  // otherwise pass here and still match `res:4k` in a `tag:` search.
  const tidy = tidyTagName(name);
  const i = tidy.indexOf(":");
  if (i <= 0 || i === tidy.length - 1) return null;
  const prefix = tidy.slice(0, i).toLowerCase();
  return reserved.includes(prefix) ? prefix : null;
}

export function isReservedTagName(
  name: string,
  reserved: readonly string[] = RESERVED_TAG_PREFIXES,
): boolean {
  return reservedTagPrefix(name, reserved) !== null;
}

/** Marker in the error a reserved-name rejection throws, so the renderer can
 *  tell it apart from a database failure without matching a whole sentence. */
export const RESERVED_TAG_ERROR = "reserved tag namespace";

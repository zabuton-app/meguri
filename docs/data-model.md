# Data Model

Each workspace has its own SQLite database for its file index, and every
workspace shares one library database for the metadata the user curates. This
document covers the storage layout, the schema, the versionless migration
scheme, the `meta_key` design that keeps user-edited metadata durable, the
shared library, full-text search, and the query layer.

## Storage layout

The library lives at the top of Electron's `userData`. A workspace's generated
files live in a directory named after the workspace's path hash:

```text
<userData>/
├─ library.sqlite      # metadata every workspace shares (WAL mode)
├─ library-backups/    # dated copies of it (see The shared library)
└─ roots/<hash>/
   ├─ db.sqlite        # this workspace's database (WAL mode)
   ├─ db.pre-shared-metadata.sqlite
   │                   # its copy until a library copy holds the move
   └─ thumbs/          # generated thumbnails (WebP)
```

Removing a workspace deletes its `roots/<hash>/` directory. The library is
never deleted, so the metadata of a removed workspace's files stays and comes
back when the same files are added again. A workspace whose metadata could not
be merged into the library yet keeps its directory instead, metadata and all.

`electron/core/paths.ts` resolves these paths. The top-level
[README](../README.md#where-data-is-stored) is the canonical description of the
full storage tree.

## Schema

All DDL lives in `electron/core/db.ts`: `CORE_DDL` for the workspace database,
`LIB_DDL` for the library. `openDb()` attaches the library to every workspace
connection as `lib`, and the query worker's read-only handles attach it too.
Both databases open in WAL mode with `synchronous = NORMAL`, and the connection
has `foreign_keys = ON`.

An unqualified table name resolves in `main` first, then in `lib`, so queries
name the metadata tables without a schema. Every name in `LIB_DDL` is written
with `lib.`: an unqualified `CREATE INDEX` or `CREATE TRIGGER` would land in
`main`.

In the workspace database (`CORE_DDL`):

- `scan_roots` — the registered root for this database, with `last_scan_at`
  and `mountpoint` (whether the root was a mountpoint at the last scan).
- `files` — the file index: `rel_path`, `abs_path`, `kind` (`video` | `image` |
  `audio`), size/mtime/inode, `content_hash`, media metadata (`width`, `height`,
  `duration`, `codec`, `fps`, `captured_at`), `thumb_path` / `thumb_status`,
  `deleted_at` / `excluded_at` / `scan_excluded_at` markers (the last set
  with `deleted_at` on a file a scan exclusion hides; see
  [Scan exclusions](media-pipeline.md#scan-exclusions)), and `name_key`, the
  name sort's key
  (see [Name sort](#name-sort)). For audio, `width` / `height` / `fps`
  stay NULL even when the file embeds cover art — the artwork's dimensions
  describe the jacket, not the track. Images keep `fps` NULL too, except
  animated ones (a GIF with more than one frame, or an APNG): ffprobe reports a
  default 25/1 for a still, which is not a property of the file. A tiled
  HEIF/AVIF (as phone cameras write) keeps `width` / `height` NULL: depending
  on the version, ffprobe reports one tile's size, 0x0, or no stream at all,
  never the full image. Its stored `meta` keeps only the first tile's stream.
  `meta` holds the ffprobe output; the subtitle filter reads its streams
  directly, matching only the text codecs the player shows
  (`shared/embeddedSubtitles.ts`), so it has no column of its own.
  `exif` holds what a photo's EXIF says (`PhotoExif` in `shared/photoInfo.ts`:
  camera, lens and exposure) as JSON: `'{}'` when the photo was read and had
  none, NULL until it is read, and always NULL for video and audio. A photo's
  `captured_at` comes from its EXIF date (see
  [Metadata and thumbnails](media-pipeline.md#metadata-and-thumbnails)). A
  changed file's `exif` is dropped until it is read again, and
  `idx_files_exif_pending` finds the photos still to read (see
  [Derived tags](#derived-tags)).
  `sample_rate` (Hz), `bit_depth`, `channels` and `bit_rate` (bits per second)
  hold what an audio file's `meta` says of its sound, read by `audioInfo()`
  (`shared/audioInfo.ts`) as the detail view reads it, for the audio search
  directives (#961). Bit depth is the source's and stays NULL for floating
  point samples and most lossy codecs; the bitrate is the audio stream's, or
  the container's when the stream gives none (FLAC, Opus). They are written
  with the rest of the probe (`updateExtractedMeta()`), NULL for video and
  images even when a video has a soundtrack, cleared by a rebuild, and filled
  once from the stored `meta` on a database from before them
  (`backfillAudioColumns()`, marked by the `audio_columns_filled` setting).
  `cover_rel_path`, `cover_mtime` and `cover_size` describe the image next to
  an audio file its thumbnail came from (#962), NULL when the thumbnail came
  from the file itself or there is none, and cleared by a rebuild; a scan
  compares them with the image it would pick now (see
  [Metadata and thumbnails](media-pipeline.md#metadata-and-thumbnails)).
- `tags` (library) — the tag master, unique on `(namespace, name)`. An empty namespace
  means the tag is the user's own; a non-empty one means it is owned by a
  pipeline (see [Derived tags](#derived-tags)). The constraint tells
  spellings apart, but the code does not: two names are one tag when their
  `tagIdentityKey()` (`shared/tags.ts`) is the same — case aside, over all of
  Unicode, so `Trip` and `trip` are one tag and so are `Été` and `été`.
  Spacing, composition and invisible characters aside too (`tidyTagName()`):
  auto tagging stores names composed (NFC), with each run of whitespace as one
  space and control and format characters dropped, while a name typed by hand
  is kept as typed, so `New  Name` and `New Name` are one tag. Adding a
  tag by hand, the bulk editor, rename, auto tagging, the detail view's name
  parts and the `tag:` search all compare by it; SQL reaches it as the
  `tag_key()` function each connection registers, since SQLite's own `lower()`
  and `NOCASE` stop at ASCII. A name another spelling already has lands on
  that tag in its existing spelling. A library from before this rule may hold
  two such rows; they stay, a name that means both resolves to the one spelled
  exactly so, else the older (`findManualTag()`), and renaming one to the
  other merges them. The `All` view's catalog lists spellings apart.
- `settings` — a key/value store, holding the derived-tag ruleset version (see
  [Derived tags](#derived-tags)), the files auto-tagging still owes (see
  [Auto tagging](#auto-tagging)) and how far `files_fts` has followed the
  library's tag changes (see [Full-text search](#full-text-search)).
- `files_fts` — the FTS5 virtual table (see below).

In the library (`LIB_DDL`):

- `tags` — the tag master (described above).
- `file_meta` — durable user metadata (see below).
- `meta_tags` — tag associations.
- `play_history` — playback history.
- `scene_bookmarks` — user-created scene positions.
- `tag_changes` — the `meta_key`s whose user tags changed (see
  [Full-text search](#full-text-search)).
- `migrated_workspaces` — the workspaces found on the library: merged into it,
  or created after it, and whether their own tables are gone yet (`complete`;
  see [The shared library](#the-shared-library)).
- `app_settings` — the app's settings (see [App settings](#app-settings)).
- `collections`, `collection_items` — user collections and their files, in
  order (`position`; see [App settings](#app-settings)).
- `smart_collections` — saved searches, newest first (`position`), and which
  one is the default (see [App settings](#app-settings)).

The last four are created by `openSettingsDb()`, not `LIB_DDL`: they are read
before any workspace attaches the library.

## Versionless migrations

Migrations deliberately use **no version number**. There is no `SCHEMA_VERSION`
and no `user_version`. Existing on-disk databases are reconciled by two
idempotent mechanisms in `db.ts`:

- `CREATE TABLE IF NOT EXISTS` in `CORE_DDL` for whole tables.
- `backfillColumns()`, which uses `hasColumn()` to add columns one at a time with
  `ALTER TABLE ... ADD COLUMN`, each step safe to run repeatedly.

This avoids a past failure mode where bumping `user_version` first left columns
missing on databases that never received the corresponding `ALTER`. To evolve the
schema: add the DDL (so fresh databases get it) and, for a new column on an
existing table, add the matching idempotent `ALTER` to `backfillColumns()`.

Indexes go in `CORE_DDL` too — `openDb()` re-executes it on every open, so
`CREATE INDEX IF NOT EXISTS` reaches existing databases without any entry in
`backfillColumns()`. The same holds for `LIB_DDL`.

Some changes cannot be made in place, and are detected from the stored state
instead of a number: `migrateFilesTable()` rebuilds `files` when the DDL stored
in `sqlite_master` shows an outdated `CHECK` or `meta_key` expression, and the
move of a workspace's metadata into the library (see
[The shared library](#the-shared-library)) runs while that workspace still has
its own `file_meta` table. Each step changes nothing when run again.

The `auto_meta_ruleset_version` row in `settings` is **not** an exception to this
rule. It versions _derived data_, not schema: it gates nothing about DDL, and a
database whose marker is missing or stale simply has its derived tags rebuilt on
the next scan.

## Metadata and `meta_key`

User-edited metadata is split into `file_meta`, whose primary key is **not**
`files.id` but `meta_key`:

```text
meta_key = COALESCE(content_hash, 'p:<abs_path>')
```

`files.meta_key` is a `VIRTUAL` generated column computing the same expression.
It prefers `content_hash` and falls back to the file's absolute path when no
hash is available. The fallback is the absolute path rather than a root-scoped
`rel_path` so that it cannot collide with a file of another workspace; DBs from
before this change are rebuilt once on open and the metadata under their old
`p:<root_id>:<rel_path>` keys is moved to the new ones. Because metadata is
keyed this way, it **survives file moves, renames, and rebuilds of the
`files` / `files_fts` tables** — anything that would change or regenerate
`files.id`. (An index rebuild keeps `files.id` itself: it soft-deletes and
resets the rows, and the rescan revives them in place.) It is also what makes
the library shared: two workspaces holding the same content (the same
`content_hash`) read and write the same rows.

The renderer's caches follow the same rule: a change to a file's metadata
(favorite, rating, tags, the resume position, bookmarks) is patched onto every
cached row and detail with the same content hash, in any workspace
(`patchFileRowInCaches` and `patchFileDetailInCache` in
`src/lib/queryCache.ts`), so the file's copies on screen show it at once. A
file without a hash shares its metadata with none.

When a file gains its first hash, `migrateMetaKey()` moves its metadata from
the path key to the hash. Another workspace's copy may already hold metadata
under that hash; the two are merged by the rules below.

When the content of a file changes at the same path (its tags or cover art
edited, a recording that grew), it gets a new hash but stays the same file to
the user: the path, not only the hash, tells it apart. `copyMetaKey()` copies
its metadata to the new hash, plays and bookmarks included, merged by the rules
below into what the library already holds there. It is copied rather than
moved, since another file, in this workspace or another one, may still have the
old content. Only the user's tags are copied; the tags derived from the content
(resolution, codec and so on) are derived again for the new content.

Where the path and the hash disagree, the path decides, and the outcome is
accepted as it is:

- another file's content copied over this one: this file's metadata is merged
  into that content, so the other file shows it too
- two files that swap their content: both end up with both files' metadata
- an edit undone: the content gets back its old metadata merged with what was
  set in between, so a favorite or a tag removed in between comes back
- a copy of the old content still listed: the same plays show under both

Nothing is copied to or from empty content: every empty file (truncated by a
failed sync, or not written yet) has the same hash, which would gather all
their metadata and hand it to each one that gets content. A changed file moved
or renamed in the same step is not recognized, and starts without metadata.
The copies left under old hashes are not cleaned up, so a tag kept only there
still counts as in use for tag completion.

`file_meta` holds `favorite`, `rating` (0–5), `last_accessed_at`, and
`thumb_offset_sec` (the user-chosen thumbnail frame offset, `NULL` meaning the
auto-extracted representative frame), `resume_position`, and `note` (the
user's free-form note as Markdown, `NULL` when there is none). A note that is
only whitespace is stored as `NULL`. The IPC boundary caps a note at
`NOTE_MAX_MARKDOWN` characters of Markdown, and the editor stops input at
`NOTE_MAX_CHARS` characters of text (`shared/note.ts`).

## Derived tables

These tables are keyed by `meta_key` for the same durability reason:

- `meta_tags` — tag associations (`source`, optional `score`). `source` is
  `manual` for hand-applied tags and `auto-meta` for the metadata classifier.
- `scene_bookmarks` — user-created scene positions in a video (`sec >= 0`),
  distinct from the auto-generated evenly-spaced scenes the player shows.
- `play_history` — playback records (`played_at`, `position`, `via` =
  `browser` | `external`).

## The shared library

Before the library, every workspace database held its own `file_meta`, `tags`,
`meta_tags`, `scene_bookmarks` and `play_history`. `migrateWorkspaceMetadata()`
(`electron/core/library.ts`, called from `Core.init`) moves them on the first
open after the upgrade:

1. Copy the workspace database to `db.pre-shared-metadata.sqlite`
   (`VACUUM INTO`). If the copy cannot be written, the workspace keeps working
   on its own tables, which shadow the library's, and the next open tries
   again.
2. Merge its tables into the library and record it in `migrated_workspaces`,
   in one transaction.
3. Drop its own tables, in another transaction of their own. Then mark the
   record `complete`. A workspace recorded but not complete still has its own
   tables, and is treated as not merged until it is. The drop is kept small
   on purpose: a drop that failed after the merge had committed would leave
   the workspace writing to its own tables, edits the next merge would undo.
4. Rebuild `files_fts` from the library. A failure here is logged and leaves
   the index behind; `catchUpTagIndex()`, which `Core.init` runs right after,
   or the next open rebuilds it.
5. Keep the copy. Once the move is complete, the library is the only place
   that metadata lives, so `Workspaces.dropCoveredBackups()` deletes the copy
   only when a copy of the library taken after it exists.

A workspace recorded already but still holding its own tables — an older
version recreated them after a downgrade — is merged again before they are
dropped. A failure in either transaction is logged and leaves the workspace,
and its copy, as they were until the next open.

At startup, `Workspaces.bootstrap()` lists the registered workspaces that
have a database but no record in the library, reading `migrated_workspaces`
without opening any workspace, and leaves them unopened: until they have
merged, nothing else opens them. Once the window has loaded,
`Workspaces.mergePending()` opens them one at a time, so each one merges. The
window shows a modal with how many are done (`app_status.libraryMerge` and
the `library:merge` event, `LibraryMergeModal`). When it closes, a notice
names any workspace that could not be merged and why, with a "Try again"
button. Trying again (`Workspaces.beginRetry()`, then `retryMerge()`) makes
those workspaces pending again at once, so the modal comes back while their
scans and passes stop, then merges them the same way. Scans start after it.

The library is the one copy of every migrated workspace's metadata. Before
any workspace opens it, `maintainLibrary()` (`electron/core/libraryBackup.ts`)
runs `PRAGMA quick_check` on it:

- A sound library gets a copy in `library-backups/` when the newest copy is a
  day old or more. The five newest copies are kept.
- A damaged library is renamed to `library.damaged-<ms>.sqlite`, and the
  newest sound copy is put in its place, as it is for a library that has gone
  while copies of it exist. The window says so, and from when the copy is:
  anything changed after it is lost. The copy's change log is emptied and its
  sequence moved far ahead, so every workspace rebuilds its keyword index.
- A library that is gone while copies of it exist, after none of them could
  be put back (a full disk, for one), stops the startup with an error
  (`isLibraryLost()`): opening the workspaces would start an empty library in
  its place and push the good copies out.
- A damaged library with no copy, or one that cannot be read, is left as it
  is.

A copy is also taken right after workspaces merge into the library, since
their own tables are gone by then, unless none of them merged. The
workspaces' own copies are deleted after it. A workspace merged some other
way (a tag rename reaching every workspace, a removal) keeps its copy until a
later startup finds a library copy newer than it. No workspace copy is deleted
in a session that put the library back from a copy.

A library put back from a copy older than a workspace's merge has no record of
that workspace, whose own tables are gone. Its own copy still holds them:
opening it merges them into the library again from there. A copy dated ahead
of the clock counts as the stalest, never as the newest.

Rows for the same `meta_key` are merged so that nothing the user set is lost:

| What                                  | Rule                                                                                                     |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `favorite`                            | either one set                                                                                           |
| `rating`, `last_accessed_at`          | the higher                                                                                               |
| `thumb_offset_sec`, `resume_position` | the newer row's, unless it has none                                                                      |
| `note`                                | both, held one first, joined by a `---` line; one that is already a whole part of the other is not added |
| `tags`                                | matched on the exact `(namespace, name)`                                                                 |
| `meta_tags`                           | one row per `(meta_key, tag, source)`                                                                    |
| `scene_bookmarks`                     | one within `BOOKMARK_NEAR_EPS` of another is not added                                                   |
| `play_history`                        | identical events are kept once                                                                           |

Merging the same rows again changes nothing. `FILE_META_MERGE_SET` in
`queries/meta.ts` holds the `file_meta` rules for this merge,
`migrateMetaKey()` and `copyMetaKey()`.

Since every workspace reads the same rows, an edit made in one shows in every
workspace holding the same content. Tag rename, merge and delete, and clearing
the play history, apply to every workspace whichever one is in view. They run
once, on a connection that uses the library, plus once on each workspace still
on its own tables. A workspace the library has no record of is opened first,
so its merge runs; `migrated_workspaces` records every workspace found on the
library as complete, so the others are not opened for it. When every open
workspace is still on its own tables, one the library records is opened so the
write reaches the library too. The history views show only
events for files alive in the workspaces they list, and the `All` view lists
an event two workspaces share once.

Metadata is never collected: the library keeps rows for files no workspace
holds any more, so a removed workspace added again gets its metadata back.

### App settings

The app's settings (`AppConfig` in `electron/core/appConfig.ts`: workspaces
and preferences) are rows of `app_settings (key, value)`, one per field, the
value as JSON. Every read parses each field on its own, so a value
that does not validate falls back to its default without taking the others
with it. `updateConfig()` writes only the fields a change touched, in one
transaction.

The settings are read once when the library is opened at startup. If that
read fails, the app runs on the defaults and writes no setting for the
session, as when the library cannot be opened at all. A read that fails later
serves the settings as last read, never the defaults, so a write made from
them cannot replace what is stored with defaults (#734).

They used to live in `<userData>/config.json`. A launch that finds no import
record (`_config_json_imported_at`) imports it, over whatever `app_settings`
holds, and records the import in the same transaction; the file is then left
alone. A library put back from
a copy taken before the import imports it again.

The paired PCs (`peers`: the switch and each PC's name, addresses, port,
certificate fingerprint, workspace list, collections (ID, name, emoji, locked, count; no items) and sealed token; see
[Other PCs](peers.md#what-is-stored)) and the phone host's settings
(`remoteAccess`) are rows of `app_settings` like the rest.

User collections have tables of their own (`electron/core/collectionStore.ts`),
so a change writes only its rows: adding a file is one insert, however many
files the collections hold, and rearranging a collection updates the
`position` of the files moved. An item still refers to a file by
`workspace_id + file_id`. `Workspaces` keeps the collections in memory and
writes each change through. Collections kept as one JSON row of
`app_settings` (`collections`, which is also where config.json's are imported)
are moved into the tables, and the row dropped, in one transaction on the next
load; a row that is not a list is dropped and the tables kept. An import always
writes the row, so a `config.json` without collections replaces them with none,
as it replaces every setting. Collections that cannot be read at startup are
served empty and not written for the session.

Smart collections (saved searches) have a table of their own too
(`electron/core/smartCollectionStore.ts`): one row each, the `SearchQuery` as
JSON in `query`, and `is_default` on the one the list opens with (a partial
unique index keeps it to one). Each row is validated with
`SmartCollectionSchema` when it is read, so one that does not leaves the rest.
An earlier version kept them in the renderer's `localStorage`; the first launch
with no record of the move (`_smart_collections_imported_at` in
`app_settings`) moves them in and records it in the same transaction, unless
the table already holds some, which are kept. `localStorage` is not read again
after that, nor cleared, for an older version to start from. Unlike a setting,
a write that fails throws, and the renderer reports it.

Being in the library, the settings share its backups and are rolled back with
it when a damaged library is put back from a copy, except remote access: its
row is dropped from the copy before it goes in (`forgetRemoteAccess` in
`libraryBackup.ts`), so it starts off with nothing shared and no paired
devices. The copy may predate a revoke, and must not let that device's old
token in again. The settings create the
library before any workspace attaches it; until one has, it holds no metadata
and is not copied, since a copy without `tag_changes` could not be put back.
Each read or write opens its own connection and closes it, so nothing holds
the library open between them, and commits sync (`synchronous = FULL`).

## Name sort

Sorting by name follows a file manager's order (#292): case folded, and digit
runs compared as numbers, so `Ep2` comes before `Ep10`. SQLite's collations
cannot compare digits numerically, and the list pages with a keyset on the sort
value, so the order comes from a stored key: `files.name_key`, which
`naturalNameKey()` (`electron/core/nameKey.ts`) builds from the whole `rel_path`.
Files stay grouped by folder, as before. Each digit run, leading zeros dropped,
becomes its length (itself prefixed by how many digits it has) followed by the
digits (`Ep10` → `ep1210`), so the key compares as a plain string at any length;
the id breaks ties (`Ep02` and `Ep2`).

The scan writes the key with `rel_path` (insert and move). `backfillNameKeys()`
in `db.ts` adds the column to an older DB and, on every open, computes again
every key when `NAME_KEY_VERSION` changes (recorded in `settings`), or else the
keys that no longer match their path: an older app version inserts rows
without one and moves rows without updating it. Nothing in the schema calls the
key function, so an older version can still open and write the database.
`idx_files_alive_name_key` serves the sort in both directions (see
[Query layer](#query-layer)); inside a folder the folder's own files are found
on `idx_files_alive_rel_path` and sorted. The `All` merge compares the same
key.

## Full-text search

`files_fts(rel_path, tags_text)` is an FTS5 virtual table whose `rowid` matches
`files.id`. It is kept in sync by `syncFts()` in `electron/core/tags.ts`; call it
after a change to the user's own tags so the searchable `tags_text` stays
current. Derived (namespaced) tags never reach `tags_text`, so writing them needs
no re-sync. For a batch of
files — a tag rename, a merge, the derived-tag backfill — use
`resyncFtsForKeys()` in `db.ts` instead, which re-indexes a whole set of
`meta_key`s in one pair of statements. The scan's index phase does the same by
file id with `resyncFtsForIds()`, one transaction per chunk of 256 files.

A soft-deleted file has no `files_fts` row once it is removed from the index, or
once the index is re-synced or rebuilt while it is gone (both skip deleted
rows); a scan aborted before its index phase leaves new rows without one too.
When a scan finds such a file unchanged (brought back by "rescan including
excluded", or a folder that is back), `syncFiles()` reports it in `ftsMissing`,
and `runScan()` re-syncs its row along with the new, moved and changed files;
those files are not auto-tagged again.

`tags_text` holds the **user's own** tag names, joined by spaces and
deduplicated across sources. Four places produce it — `syncFts()`,
`resyncFtsForKeys()`, `resyncFtsForIds()` and the trigram rebuild — and they
must never drift, so the projection lives in a single `FTS_ROW_SELECT` constant
in `db.ts`.

Each workspace keeps its own `files_fts`, while the tags live in the library,
so a tag changed through one workspace has to reach the others' indexes.
Triggers on the library's `meta_tags` and `tags` log every `meta_key` whose
user tags change in `tag_changes`. `catchUpTagIndex()` (`library.ts`) compares
the workspace's `fts_tag_seq` setting with the log and either does nothing,
re-syncs the logged keys, or rebuilds the index. It rebuilds when:

- the index was never built from the library
- the library was replaced
- rows it needs were trimmed
- the logged keys exceed 30% of the workspace's files

`Workspaces.syncTagIndexes()` catches every open workspace up. It runs after
every channel that writes tags and after each scan; a workspace catches itself
up when it opens. The log keeps the latest 50,000 rows, so a workspace opened
later re-syncs only what it missed.

Free-text tokens are ANDed. A token may carry alternatives separated by `|`
(`yoga|ヨガ`), any of which satisfies it; `\|` is a literal `|`, for the file
names that contain one. `searchTokenTerms()` in `shared/tags.ts` is the one
place that reads this syntax. In the query, the alternatives long enough for
the trigram index become one `MATCH` with `OR`, the short ones the same `LIKE`
fallback short tokens use, and the two halves are ORed — a long alternative is
never sent to `LIKE` because a short one sits beside it, since `LIKE` is slower
and folds case for ASCII only.

The auto-tagging screen uses this to search the library for a dictionary
entry's terms (`searchLibrary()` in `src/lib/ui-events.ts`, which
replaces the text query rather than adding to it) — by the search's rules,
a substring of the path or of the tags, not by the entry's own word matching.

Generated tags are deliberately **not** indexed. The tokenizer is trigram, so
indexing `dur:long` would make a plain search for "long" return every long
video — and likewise for "short", "square", "h264".

Exact tag conditions instead live in the search as the **`tag:` directive**,
which `buildSearchTerms()` in `queries/files.ts` pulls out before the FTS split
and resolves against the `tags` table:

- `tag:beach` — a user's own tag. Clicking a tag writes this into the box, so the
  condition is visible and editable without the exact match degrading into a
  substring search that also hits file names.
- `tag:4k`, `tag:long` — a generated tag; this is the only free-text route to
  them. The bare value is enough because the categories share no values (declared
  in `AUTO_META_VALUES` and pinned by a ruleset test); the qualified `tag:res:4k`
  is accepted too.

**One prefix, both kinds.** A bare value that names a manual tag _and_ a
generated one resolves to both, which is the reading a person means by `tag:4k`;
the qualified form narrows it back down. A second prefix for generated tags was
tried and removed: nobody thinks of "my tags" and "the scanner's tags" as
separate things to search, and it only bought two vocabularies to keep straight.

Values containing spaces are quoted (`tag:"beach house"`); `splitSearchTokens()`
and `joinSearchTokens()` in `shared/tags.ts` round-trip them. A space after the
colon is folded away (`tag: beach` = `tag:beach`) inside the tokenizer, so the
chip the box draws and the SQL the query produces can never disagree about it.
`tag` is a reserved manual-tag prefix, so the directive cannot be shadowed by a
tag the user creates. The structured `SearchQuery.tags[]` field still works and
is what saved searches and Discover URLs carry.

The **`hash:` directive** finds files by content hash (#302): `hash:3fa9c1d2`
matches every file whose `content_hash` starts with those hex digits, at least
four of them (`MIN_HASH_SEARCH_LENGTH`), in any case. It becomes a range on the
indexed column (`>= prefix AND < prefix || 'g'`, every hex digit sorting before
`g`), so a file without a hash never matches. Shorter or non-hex values stay
free text. The Duplicates view copies a group's full hash and opens the list on
`hash:<hash>`, which is how a group's copies are found from the list. It is a
chip like `tag:`, and the condition row names it.

The **`ext:` directive** finds files by extension (#522): `ext:mp4` matches
the files whose `ext` is exactly `mp4`, in any case and with or without the dot
(`ext:.MP4`). It is an exact match on the column, so `mp4_backup/clip.mov` and
`.m4v` files do not match. It is a chip like `hash:`, and it is ANDed with the
other directives, so `ext:mp4 ext:mkv` matches nothing.

The **numeric directives** compare a column (#524): `size:` (bytes), `duration:`
(seconds), `width:` and `height:` (pixels), each followed by `>`, `>=`, `<`,
`<=` or no operator for equality (`size:>1gb`, `duration:<30s`,
`width:>=3840`). `size:` takes `b`, `kb`, `mb`, `gb` or `tb`, binary as `formatSize`
shows sizes (1 kb = 1024 bytes); `duration:` takes `s`, `m`, `h` or a clock time
(`1:30`, `1:02:03`), and is compared in whole seconds, as the list shows it.
No unit is the column's own. Equality is exact on the stored value:
`size:1.5gb` is 1610612736 bytes, not every file the list shows as 1.5 GB, so a
range (`size:>1.4gb size:<1.6gb`) finds those. The names are the full words
because `dur` and `res` are tag namespaces. `parseNumericSearchToken()` in `shared/tags.ts` reads
them; an unknown unit or a missing number leaves the token free text. A file
whose value is unknown (`NULL`, such as an image's duration) never matches. Two
directives on one field are ANDed, so `size:>100mb size:<1gb` is a range. They
are chips like `ext:`, and none of the four columns is indexed: the comparison
runs on the rows the other conditions leave. With a leading `-`
(`-size:>1gb`), a file whose value is unknown is kept.

The **audio directives** compare the audio columns the same way (#961):
`samplerate:` (Hz, or `khz`, 1 kHz = 1000 Hz), `bitdepth:`, `channels:`
(whole numbers) and `bitrate:` (kbps, with or without `kbps`), as in
`samplerate:>=96khz bitdepth:24 channels:2`. The bitrate is compared rounded
to whole kbps, so `bitrate:320` finds a file that reports 319,999 bps. Only
audio files have the values, so video and images never match, and a file
whose value is unknown (a lossy file's bit depth) does not match either. Their
labels are the detail view's names for the values (`media.metaSampleRate` and
so on).

The **`rating:` directive** finds files by rating (#525): `rating:>=4`,
`rating:>4`, `rating:<=2`, `rating:<2`, or `rating:3` for exactly 3. The value
is a whole number from 0 to 5, and a file without a rating counts as 0, as the
rating filter's `ratingMin` does. Any other value or comparison (`rating:6`,
`rating:3.5`, `rating:=3`) leaves the token ordinary text, as `hash:` does.
Two of them make a range (`rating:>=2 rating:<5`).

The **`is:fav` directive** finds favorites (#525). `fav` is the only value `is:`
takes; `is:` with any other value is ordinary text.

Both are chips like `hash:`, the condition row names them, and both accept a
space after the colon (`rating: >=4`). They are independent of the rating and
favorite controls of the filter bar: a directive does not set the control nor
the other way round, and when both are set both apply (AND). With a leading `-`,
`-is:fav` keeps every file that is not a favorite.

The **`note:` and `has:note` directives** look at a file's note
(`file_meta.note`) instead of its name (#350, `shared/noteSearch.ts`):

- `note:<text>` — the note contains the text, compared after
  `noteSearchKey()` (NFKC and lowercase for every script, so `note:école`
  finds `École`). Any length works, since no trigram is involved.
  Alternatives work as in free text (`note:pexels|pixabay`), a value with
  spaces is quoted (`note:"cc0 licence"`), and separate `note:` tokens are
  ANDed.
- `has:note` — the file has a note.

The note lives in the library, not in a workspace's `files_fts`, so neither
goes through the index. Each becomes
`f.id IN (SELECT id FROM files WHERE meta_key IN (SELECT meta_key FROM file_meta WHERE note IS NOT NULL …))`,
which starts from the partial index `idx_file_meta_note` and reaches the files
by their meta_key index, the form a rare tag uses (#365). A `note:` token adds
`note_match(note, terms)`, a JS function registered in `db.ts`, so every note
in the library is read on each such search; storing a folded copy of the note
is the next step if that ever shows up on large libraries. They are chips like
`hash:`, a space after the colon is folded as for the others, and with a
leading `-`, `-has:note` keeps the files without a note.

`has:` takes `note` or `bookmark`; any other value is ordinary text, as with
`is:`. **`has:bookmark`** finds the files with at least one scene bookmark
(`scene_bookmarks`, by `meta_key`), in the same form as `has:note`. Adding or
removing a bookmark reloads the views filtered by `has:bookmark` or
`-has:bookmark`.

A leading **`-` excludes** (#523): `-tag:screenshot`, `-ext:gif`, `-hash:3fa9`
and `-draft` leave out the files the same token without the `-` would match.
`parseNegatedSearchToken()` in `shared/tags.ts` reads it, and
`appendSearchConditions()` sends the token's condition, built by
`directiveCondition()` for a directive, to SQL as `NOT COALESCE((…), 0)`. A
file the condition says nothing about (`NULL`) is kept, and a directive added
there can be excluded as well. Negated free text follows the positive split
(trigram `MATCH` for 3+ code points, `LIKE` for shorter ones), each negated word
on its own, and with alternatives
(`-draft|wip`) a file matching any of them is left out. A file without a hash is
never excluded by `-hash:`, and `-tag:` with a name no tag has excludes nothing.
A query of negations only returns every other file; on 100,000 synthetic files a
page of one costs about what the positive form does. A lone `-` is ordinary
text, and a dash typed inside quotes (`"-intro"`) is text too: the tokenizer
marks it as `\-intro`, and `joinSearchTokens()` writes it back quoted. A negated
directive is a chip of its own, drawn struck through behind its `-`, and
`searchDirectiveKey()` keeps `tag:x` and `-tag:x` apart. A negated word stays
free text.

Every directive is told apart from free text by one parser,
`parseSearchDirective()` in `shared/tags.ts` (#666): the chips, the duplicate
check, the space folding and the labels read its result. A new directive is
added there and to `DIRECTIVE_PREFIXES`, then to `directiveCondition()` in
`electron/core/queries/files.ts` (its SQL) and `directiveLabel()` in
`src/lib/tagLabel.ts` (its label); each is a `switch` or a `Record` on the
directive's kind, so leaving one out does not compile.

The search is typed in the command menu, whose field starts from the search on
screen (`useSearchDraft` in `src/hooks/`, rendered by `CommandMenu`). It shows a
directive as a **chip** rather than as raw text, so it is added and removed as
one unit: a directive only means anything whole, and backspacing through the
middle of one silently turns an exact tag match into a substring search. A token
becomes a chip once the user closes it with a space — never mid-word — and
`hasOpenQuote()` keeps a space typed inside an unclosed `tag:"…` phrase from
counting as that boundary. A condition the field already carries is not chipped
twice (compared by `searchDirectiveKey()`, as `addSearchTokens()` compares a tag
click); the chip that carries it is highlighted instead. "Search for" runs the
whole field, chips and text, as the new search.

The field offers every directive (#730). A word that begins a prefix offers it
under "Search conditions", after the search row so Enter still searches (`ra`
offers `rating:`, `-ra` offers `-rating:`); picking it leaves it open for a
value. After a prefix whose values are a fixed few (`has:`, `is:`), those
values come first and Enter takes one. `ws:` and `col:` are offered for a word
alone in the field and open their page. What each kind offers is one record,
`DIRECTIVE_COMPLETIONS` in `src/lib/directiveCompletions.ts`, keyed by the
directive's kind, so a new kind does not compile until it is decided.

`ext:` takes its values from the library (#731): `ext_list_all` counts every
workspace's live files per extension (query kind `extensions`). The field
offers up to ten, those the view holds first and then by file count, the rest
muted as a tag held only elsewhere is. The list is read only once `ext:` is
typed, kept a minute, and read again where the tag catalog is: after a scan,
when a workspace is removed and when missing files are removed. `ext` has no
index, so the count reads every live file; about 15 ms for 100,000 files.

`rating:` offers its conditions (#732): five before anything is typed (`>=4`,
`>=3`, `5`, `0`, `<=2`), then every one that begins with what is typed
(`rating:>` the `>=` and `>` ones). `>5` and `<0` match no file and `>=0` and
`<=5` every file, so they are left out. Each reads in words ("4 stars and up",
"No rating" for `0`), the same in the completion, the chip's tooltip and the
condition row (`directiveLabel`).

`size:`, `duration:`, `width:` and `height:` offer a few common conditions,
which also show how each is written (`size:>1gb`, `duration:<30s`,
`width:>=1920`), narrowed by what is typed (#733). Once a number is typed,
`size:` and `duration:` offer it with each unit (`size:>500` offers `>500mb`,
`>500gb`, `>500kb`, `>500tb`; MB first since Enter takes the first), narrowed by
a partly typed unit, so a picked value always parses. `width:` and `height:`
compare one edge each, unlike the resolution tags. `samplerate:` offers a
typed number in `khz` and `hz` and `bitrate:` in `kbps` (#961). Each reads in words by its
comparison with the value as typed ("Size over 1gb", "Width 1920 or more").

Focus never leaves the input — the chips are a rendering of the query, not
widgets of their own. Once the caret runs out of text to its left, Left and
Backspace start walking back over the chips instead, highlighting one at a time;
Left/Right move the highlight, Backspace/Delete removes the highlighted chip, and
Escape, Right past the last chip, or simply typing returns to the text. Backspace
highlights before it deletes because a chip goes with no undo, and a highlight
the field placed itself (a repeat) takes one press to arm. Clicking a chip
highlights it too. In the title bar, clicking a tag that is _already_ a condition
lights its chip there: `onTagClick` in Home compares the result of
`addSearchTokens()` by reference and, when nothing changed, sends
`highlightSearchToken()` over the event bus rather than leaving what looks like a
dead click.

The completions are rows of the menu, so cmdk owns the highlight, the arrow keys,
Enter, the pointer and input methods: one list, one highlighted row, and that row
is what Enter takes. They run only with the caret at the end of the text, since a
pick replaces the last token, not while an input method composes, and not until
the field is edited (opened, it lists every command, as an empty field would).
Picking one keeps the menu open, so the search can go on being typed.

While a directive is being typed the field completes it from the tag catalog —
the user's own tags and the generated ones in one list, since one directive
matches both. The match is a case-insensitive substring — a tag is as often
remembered by a word in the middle of it — ranked prefix-first then by file
count, and capped at `MAX_TAG_SUGGESTIONS`. The tags come first, so Enter takes
the highlighted one and chips it.

An ordinary word at the end of the text (two characters, or one in Han, kana
or Hangul; not one with `|` alternatives) is offered the tags whose **names**
contain it too (#542), compared as tag names are (`tagIdentityKey`), below a
first row that searches for the whole field, so Enter does what it does with no
list. Picking a tag replaces the word with that tag's chip.

A word that begins a generated namespace's name (without `audio_`, or in full
once a `_` is typed) or its label in the app's language is also offered that
namespace's directive (`tempo` → `tag:audio_tempo:`), between the first row and
the tags. Picking it leaves the directive open, so its values are offered next:
the whole set for a closed one. Only a beginning counts, so `au` does not list
every `audio_` namespace.

The candidates come from a `tags_list_all` catalog (under the tag screen's
query-key prefix, so every tag mutation and the end of a scan invalidate it
too), kept for a minute, and filtered in the renderer: one query instead of
one per keystroke, and correct in the `All` view and in
collections, where a workspace-scoped `tags_list` cannot resolve a database at
all. The box asks for the catalog of **every** workspace
(`tags_list_all` with `allWorkspaces`), so a tag kept in another workspace is
offered too: the view's own tags come first, and the rest are marked as held in
other workspaces only. Past the catalog's cap the view's own tags are the ones
kept (`prefer`).

The tag management screen's rename, merge and delete fan out over the
workspaces in view — every workspace in `All` and in collections — and each
database resolves the names by `tagIdentityKey()`, so `Trip` in one workspace
and `trip` in another are renamed, merged or deleted together. An operation
that an auto-tagging condition reaches runs in every workspace (see
[Auto tagging](#auto-tagging)).

## Derived tags

Tags whose `source` is not `manual` are owned by a pipeline and are read-only to
the user: rename, merge and delete reject them, and the tag management screen
offers no affordance for them. Today the only such source is `auto-meta`, which
`electron/core/autoMetaTags.ts` derives during the scan from the ffprobe columns
already stored on `files`, for videos (`electron/core/videoMetaTags.ts`) and
audio files (`electron/core/audioMetaTags.ts`) also from the probe output
stored in `files.meta`, and for photos from the EXIF stored in `files.exif`:

| Namespace       | Applies to    | Values                                               |
| --------------- | ------------- | ---------------------------------------------------- |
| `res`           | video + image | `4k` / `1080p` / `720p` / `sd`, from the longer edge |
| `dur`           | video + audio | `short` (<1 min) / `medium` / `long` (>30 min)       |
| `codec`         | video + audio | normalized `codec_name` (`h264`, `flac`, `mp3`, …)   |
| `orient`        | video + image | `vertical` / `horizontal` / `square`                 |
| `fps`           | video         | `files.fps` rounded (`24`, `30`, `60`, …)            |
| `vfr`           | video         | `yes` when the frame rate looks variable             |
| `bit`           | video         | the bit depth (`8`, `10`, `12`)                      |
| `gamma`         | video         | `hlg` / `pq`, from `color_transfer`                  |
| `audio_quality` | audio         | `lossless` / `lossy`, plus `hires`                   |
| `audio_ch`      | audio         | `mono` / `stereo` / `surround`                       |
| `audio_tempo`   | audio         | `slow` (<90 BPM) / `moderate` / `fast` (≥120 BPM)    |
| `audio_bpm`     | audio         | a band of ten (`120-129`), from an embedded BPM      |
| `audio_key`     | audio         | a key name (`A minor`), from an embedded key         |
| `audio_camelot` | audio         | the same key in Camelot notation (`8A`)              |
| `audio_genre`   | audio         | each embedded genre, lowercased                      |
| `camera`        | image         | the camera (`Canon EOS R5`, `Apple iPhone 15 Pro`)   |
| `lens`          | image         | the lens model as the photo names it                 |

`audio_quality:hires` is lossless audio above 48 kHz or above 16 bit (not
counting floating-point PCM's bit depth); telephone PCM (`pcm_mulaw`,
`pcm_alaw`) gets no quality. A video's `fps` rounds its average rate, so
29.97 is `fps:30` and 23.976 is `fps:24`; the detail view shows the exact
rate. `vfr:yes` is a heuristic: `r_frame_rate` and `avg_frame_rate` disagree
(by more than 0.1%), which a variable rate causes and reading the packet
timestamps would confirm, at the cost of reading the file again; interlaced
footage can be flagged too. `bit` is `bits_per_raw_sample`, or the depth
`pix_fmt` names (`yuv420p10le`). `gamma` covers the HDR curves only: a log
curve is rarely written in `color_transfer`, so log footage gets no tag. The
detail view also shows the color transfer, the primaries and the start
timecode. The namespaces only audio files get start with
`audio_`, so they read apart from the video ones. `dur` and `codec` are
shared, with the same thresholds for both. A bare `tag:` value searches manual
tags and `res`, `dur`, `codec` and `orient` only (`BARE_SEARCH_NAMESPACES` in
`shared/tags.ts`); `fps`, `vfr`, `bit` and `gamma` are searched with their
namespace (`tag:fps:60`), since their values are numbers or `yes`; the
`audio_` ones are searched with their namespace
(`tag:audio_tempo:fast`), since their values are everyday words or whatever a
file's tags say, which a manual tag can be named too; so are `camera` and
`lens` (`tag:camera:Canon EOS R5`). A camera's name is its `Model`, with the
maker in front when the model does not start with it, and the maker's company
suffix dropped (`NIKON CORPORATION` reads as `NIKON`). The search shows a
generated tag's chip as its category and value (`Tempo: Fast`). Completion
offers every value of a closed set (`CLOSED_TAG_VALUES`) once its namespace is
typed, `tag:audio_quality:` for one, even when no file carries it yet.

An audio file's embedded tags (`TBPM` / `TKEY` in ID3, `BPM` / `INITIALKEY` in
Vorbis comments, `tmpo` in MP4, and `genre`) are read from the container's and
the audio stream's tags, whatever their case; the first value that can be read
wins, and one that cannot gives no tag. A key is understood as a name (`Am`,
`F#m`, `Bb`), in Camelot (`8A`) or in Open Key (`1m`), or as several of these
that agree (`8A - Am`). The backfill reads `files.meta` for video and audio rows only,
and a changed file's stored output is dropped until it is probed again.

Application is a diff against the current `(meta_key, source)` rows, so
re-scanning an unchanged library writes nothing. Files that the scan classifies
as `unchanged` or `moved` never enter the thumbnail pool, so an existing library
is filled in by a separate chunked pass in `runScan()` (progress phase `tags`),
gated on a ruleset version recorded in the `settings` table under
`auto_meta_ruleset_version`. Bumping `AUTO_META_RULESET_VERSION` re-derives every
file on the next scan.

A photo's EXIF is not stored on an unchanged file either, so the scan reads it
in a pass of its own before that one (`electron/core/exifBackfill.ts`, progress
phase `exif`): every photo whose `exif` is still NULL, by id in chunks, the
files read in a pool and each chunk written in one transaction with its
derived tags. Its progress is the rows themselves, not a version: a pass cut
short resumes where it stopped, and a photo it could not read (a share that
dropped out) stays NULL and is tried again by the next scan. While a photo is
unread its derived tags are left as they are, not derived without its EXIF:
they belong to its `meta_key`, which another copy may share and have read. Once every photo
is read, the pass finds nothing through `idx_files_exif_pending` and reads no
file.

The set of namespaces is **not closed**. No code that decides tag _identity_ may
enumerate it: search tokens resolve against the `tags` table itself, and the tag
screen sorts unknown namespaces after the known ones rather than dropping them.
One exception is deliberate: a _bare_ `tag:` value reaches only the
namespaces in `BARE_SEARCH_NAMESPACES` (besides manual tags). A namespace
missing from it is not lost, since its qualified form (`tag:ns:value`) always
resolves; it only cannot be reached without its namespace, which is the safe
side for a namespace whose values can be the names of manual tags.

## Auto tagging

Rules and a keyword dictionary propose tags from a file's **name**, and folder
rules from where the file is. The engine
is `shared/autoTag.ts`, shared by both processes so the auto-tagging screen
previews with the code a scan runs:

- A **rule** is a regular expression run globally over the name without its
  extension. Each match names a tag through a template (`$1`), optionally split
  on `, 、 / ／ ・`, case-folded, and dropped when it is in the rule's exclude
  list. The built-in rules cover a leading code prefix and bracketed text;
  they ship switched off, and the screen can reset them to that state.
- A **folder rule** goes by where a file is rather than by its name: every
  file under a folder of one workspace — subfolders included — gets the rule's
  tags. The folder is kept as the workspace id plus the path inside it, in the
  normalized form of `shared/folderPath.ts` (`""` is the whole workspace).
  Comparing paths cannot hang, so a scan adds these in the main process to
  what the worker returned for the names. `withFolderTags()` is the one place
  the two are put together; the screen's Folders tab lists the files under a
  rule by the same comparison.
- A **keyword** is some terms to find and the tags to add: finding any of the
  terms in the name (again without its extension) proposes every one of the
  tags; in `word` mode an ASCII term must stand between non-alphanumerics. An
  entry written before it had tags of its own (one `tag` plus `aliases`) is
  read as those terms, adding that tag.

Unlike [derived tags](#derived-tags), what the engine proposes is attached as
the user's **own** tags: no namespace, `source = 'manual'`, indexed in FTS,
removable per file. A name that differs from an existing tag only by case
reuses that tag, by the same rule as every other path (see `tags` under
[Schema](#schema)).
Attaching only ever adds — changing a rule does not take back what it already
tagged — and `attachAutoTags()` reports exactly the pairs it added, which is
what rolls back an apply that failed partway (kept in memory in the main
process, not persisted). The screen keeps no record of what it applied: taking
a tag off again goes by what the files carry, through `auto_tag_edit`. Renaming
a tag of a keyword or folder rule on the screen offers to move the files the
condition reaches from the old tag to the new one, by the same reading.

The tag screen's rename, merge and delete reach the conditions too, so the
next scan does not put the old name back. Like the tags, the conditions are the
app's, not a workspace's: when a keyword entry or folder rule names one of the
tags, those conditions are rewritten with the operation (`retagConditions()` in
`shared/autoTagConditions.ts`). A delete drops the tag from them; one left with
no tags stays. The operation's tags resolve by `tagIdentityKey()`, as the
conditions are matched. The conditions are written after the databases, so a
refused operation changes neither, and one that fails partway is finished by
doing it again. Regex rules name their tags through a template
and are left alone.

The screen sends ids it loaded earlier, and meanwhile a move gives a file
another name, or a rebuild drops the row of a file that is gone. So
`auto_tag_apply` and `auto_tag_edit` take, with each id, the place the screen
read it at, and write only to the files still there (`keepStillAt`, the same
check a scan's pass makes before its writes); the rest come back as `moved`, and
the screen reads the files again. Each call is split to fit the file count, the
(file, tag) pairs and the places' total length (`MAX_AUTO_TAG_PLACE_CHARS`).

The configuration (`rules`, `keywords`, `folders`, `applyOnScan`, dismissed
suggestions and excluded terms) is app-wide, in the `autoTag` setting (`app_settings`).
With `applyOnScan` on, `runScan()` runs the engine over the files the scan
inserted, updated or moved, ahead of the FTS sync and the thumbnail pool. The
ids still owed are kept in `settings` under `auto_tag_pending` until the pass
completes, because a scan aborted in between reports those files as unchanged
the next time round.

In the main process the part of the engine that reads names is evaluated in a
worker thread (`electron/autoTagWorker.ts`, driven by `AutoTagWorkerClient`): a
rule is an arbitrary regular expression, and one that backtracks without end
cannot be interrupted on the thread running it. The engine crosses to the
worker once, under a version, and each chunk then carries only the names and
the version it is for. The worker holds the last few engines sent
(`AUTO_TAG_ENGINES_HELD`), so passes running side by side do not resend theirs
at every chunk; the client counts them the same way and sends an engine ahead
of a chunk the worker would not hold it for, a new worker's first included.
The worker runs a chunk's rules
one at a time (`deriveChunk`) and names each as it starts, then the keywords
(which are blamed on no rule); the client watches
the worker rather than each request, so time spent queued behind another pass
does not count. A worker silent for the whole budget is stuck in the rule it
last named: that rule is left out from then on (known by what it does, so an
edit gives it another chance), the worker is terminated, and everything waiting
is sent again to a new one. A rule that hangs therefore costs its own tags and
nothing else. A worker that cannot run fails closed — nothing is evaluated on
the main thread in its place; the scan logs it and carries on with the folder
rules' tags only, and the files stay owed for what their names give.

`shared/autoTagAnalysis.ts` builds the screen's views on top of the engine —
suggestions (frequent words of the names that no rule or keyword produces
yet) and a file name cut into taggable parts for the detail view. Those
run in the renderer over the names loaded by `auto_tag_files` (capped at
`MAX_AUTO_TAG_FILES`); every write goes through `auto_tag_apply` or
`auto_tag_edit`, which only say which files get which tags.

A user's regular expression never runs on the renderer's own thread: one that
backtracks without end would hang the screen. The screen runs the rules in a
worker (`src/routes/AutoTag/rules.worker.ts`), rule by rule over the names,
each chunk of names under the same deadline a scan's worker has. A rule that
misses it is given up on — the worker is ended and a new one carries on with
the rules after it — and shown as too slow, left out of the preview and the
suggestions until its pattern is changed. What a rule finds comes back in a
size that does not grow with how much it matches: a count, the positions it
matches, the matches for the rows the editor draws, and the words a
suggestion has to know about. Where no worker can start the rules are not
run at all. The keywords, escaped literals, are run in place.

"Apply to existing files" writes chunk by chunk; when a later chunk fails, the
ones before it stay, and the caches and the screen are read again so that they
show it.

`config.ignored` holds suggestions dismissed on the suggestions tab. Common
words (`STOP_WORDS` in `shared/autoTagAnalysis.ts`) are never suggested.
Neither changes what the rules or the dictionary themselves produce. An
`excludedTerms` list an earlier version stored is no longer read.

## Query layer

`electron/core/queries.ts` is a barrel that re-exports the implementations split
across `electron/core/queries/`:

- `files.ts` — `searchFiles`, `randomFiles`, `fileDetail`, and the favorite
  filter.
- `meta.ts` — metadata reads and writes.
- `bookmarks.ts` — scene bookmark operations.
- `thumbs.ts` — thumbnail-related queries.
- `scanRoots.ts` — scan-root bookkeeping.

Workspace databases are never `ANALYZE`d. Without statistics, SQLite reads
`deleted_at IS NULL` off `idx_files_alive` and sorts every live row for each
page. For an unfiltered list, `searchFiles` therefore names the sort index with
`INDEXED BY` (`pinnedSortIndex()`): `idx_files_alive_name_key` for the name
sort, `idx_files_alive_captured`, `idx_files_alive_btime` and
`idx_files_alive_added` for those orders newest first, and
`idx_files_alive_hash` for the hash order ascending. The opposite direction
of the date and hash orders is left to the planner, as each of those indexes
yields only one. So is any
filtered list: without statistics nothing tells how few rows a filter leaves,
and for a rare one, walking the sort order to fill a page reads every live row.
A list filtered only by exclusions (every search token starts with `-`, and
nothing else filters) is pinned in the name and added orders (#670): an
exclusion usually leaves most files, so a page fills at once. The captured,
btime and hash orders are not, as their index order is unrelated to the
table's; when an exclusion leaves almost nothing, the walk reads every row at
random.
Tag filters (`tags[]` and `tag:`) are the exception: they count the tag's
`meta_tags` rows first, across the whole library and capped at
`RARE_TAG_ROWS`. Under the cap, the condition is an `IN` on `files.id` that
starts from `idx_meta_tags_tag` and looks the files up by `meta_key`; written
as `f.meta_key IN (...)`, the planner would still walk `idx_files_alive`.
Above it, the tag stays a per-file `EXISTS`, since collecting every match
costs more than checking each file.
The plan tests in `electron/core/__tests__/indexes.test.ts` that check these
run without statistics.

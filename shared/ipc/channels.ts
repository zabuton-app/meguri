// IPC channel input schemas + output types — single source of truth for both
// processes. Main validates incoming payloads against ChannelInputs; the
// renderer's typed invoke wrapper uses ChannelOutputs to type the response.
// Output is declared as TypeScript types rather than Zod schemas because the
// renderer trusts data coming from main (no runtime check needed).
import { z } from "zod";
import type { CommandJob, CommandPreview, CommandsState } from "../commands.js";
import type { DownloadOriginEntry } from "../downloadOrigin.js";
import type { SubtitleCue } from "../embeddedSubtitles.js";
import type { PhotoDetailsResult } from "../photoInfo.js";
import type {
  AppStatus,
  CrashReport,
  DuplicatesResult,
  FileDetail,
  FileRow,
  FolderFilesResult,
  FolderListing,
  HistoryPage,
  HomeLayout,
  HomeSettings,
  LogoId,
  MissingFilesResult,
  PetEntry,
  SceneBookmark,
  SearchResult,
  StoredSmartCollections,
  TagList,
  ExtList,
  UpdateInfo,
  UserCollection,
  WorkspaceStats,
  WorkspacesList,
} from "./schema.js";
import {
  ActivityMetricSchema,
  TimelineAxisSchema,
  DaySchema,
  FolderPathSchema,
  GraphDimsSchema,
  GraphNodeKeySchema,
  GraphScopeSchema,
  HistoryQuerySchema,
  LogoIdSchema,
  SearchQuerySchema,
  SmartCollectionSchema,
  AutoTagConfigSchema,
  ExclusionPatternSchema,
  type RemoteAccessState,
  type RemoteOpenCodes,
  type RemotePairing,
  type RemotePeerCode,
  RemoteThemeReportSchema,
  PlaybackReportSchema,
  type PeerAddResult,
  type PeerCodeInspection,
  type PeersState,
  TagRefSchema,
  HomeLayoutSchema,
  HomeSettingsSchema,
} from "./schema.js";
import {
  MAX_AUTO_TAGS_PER_FILE,
  MAX_AUTO_TAG_PAIRS,
  MAX_AUTO_TAG_PLACE,
  MAX_AUTO_TAG_PLACE_CHARS,
  type AutoTagApplyResult,
  type AutoTagConfig,
  type AutoTagLibrary,
} from "../autoTag.js";
import {
  EVENT_CHANNELS,
  INVOKE_CHANNELS,
  type EventChannel,
  type InvokeChannel,
} from "./channelNames.js";
import {
  MAX_BULK_FILES,
  MAX_BULK_TAG_NAMES,
  MAX_TAG_LIST,
  MAX_TAG_NAME,
} from "../tags.js";
import { MAX_WORKSPACE_ID } from "../workspaceIds.js";
import { NOTE_MAX_MARKDOWN } from "../note.js";
import { DISCOVER_ORDERS, DISCOVER_SHOWN_MAX } from "../discover.js";
import {
  GRAPH_LAYOUT_MAX_NODES,
  GRAPH_MAX_FILES_HARD,
  type GraphPayload,
} from "./graph.js";
import { ACTIVITY_MAX_DAYS, type ActivityDays } from "./activity.js";
import type { TimelineCounts } from "./timeline.js";
import { daySpan, parseDay } from "../day.js";
import { MAX_FOLDER_FILES_PATHS, ROOT_FOLDER } from "../folderPath.js";
import { MAX_MEDIA_SEC } from "../resume.js";
import {
  MAX_EXCLUDED_FOLDERS,
  MAX_EXCLUSION_PATTERNS,
  type ExclusionPattern,
} from "../scanExclusions.js";

export { EVENT_CHANNELS, INVOKE_CHANNELS };
export type { EventChannel, InvokeChannel };

/**
 * How many file ids a files_bulk_tag payload carries, counted off the RAW value
 * before zod validates any of it.
 *
 * A cap expressed as `.max()` on the parsed array does not protect the main
 * process: zod validates every element first and only then checks the length or
 * runs a refine, so a payload of 5,000 groups x 5,000 ids costs ~800ms of
 * synchronous validation before being refused — with better-sqlite3 and the
 * media server on the same loop, that is the whole app frozen. Gating on the
 * raw shape costs one pass over the groups, and bounds what the real schema
 * then has to parse.
 *
 * A non-array, or a group whose fileIds is not an array, counts as nothing: the
 * schema behind the gate is what reports those as type errors.
 */
function bulkTargetFileCount(raw: unknown): number {
  if (!Array.isArray(raw)) return 0;
  let n = 0;
  for (const group of raw) {
    const ids = (group as { fileIds?: unknown } | null)?.fileIds;
    if (Array.isArray(ids)) n += ids.length;
    if (n > MAX_BULK_FILES) return n;
  }
  return n;
}

/**
 * Whether any group carries an over-long workspace id, checked on the raw value
 * for the same reason the count is: a workspace id is a 16-character path hash,
 * so a payload of 5,000 groups each naming a megabyte-long id is nothing but a
 * way to make the main process handle megabytes. Counting files alone would let
 * it through, since the count is what it claims to be.
 */
function hasOversizedWorkspaceId(raw: unknown): boolean {
  if (!Array.isArray(raw)) return false;
  return raw.some((group) => {
    const id = (group as { workspaceId?: unknown } | null)?.workspaceId;
    return typeof id === "string" && id.length > MAX_WORKSPACE_ID;
  });
}

/**
 * A selection addressed for a bulk edit: file ids grouped by the workspace that
 * owns them, because a file id only means something inside its own database —
 * the "All" view and collections routinely send several groups.
 *
 * The size gate runs on the raw value and short-circuits, so an oversized
 * payload is refused before a single id is validated. Every group needs at
 * least one id, so capping the group count at the same number as the ids is not
 * a second rule — it is the same one.
 */
const BulkTargets = z
  .unknown()
  .refine(
    (raw) =>
      !Array.isArray(raw) ||
      (raw.length <= MAX_BULK_FILES &&
        bulkTargetFileCount(raw) <= MAX_BULK_FILES &&
        !hasOversizedWorkspaceId(raw)),
    { message: `too many files (max ${MAX_BULK_FILES})` },
  )
  .pipe(
    z
      .array(
        z.object({
          workspaceId: z.string().min(1).max(MAX_WORKSPACE_ID),
          // Positive: ids come from `files.id`, an INTEGER PRIMARY KEY. A
          // negative or zero id matches nothing, so accepting one only means
          // carrying work that cannot do anything.
          fileIds: z
            .array(z.number().int().positive())
            .min(1)
            .max(MAX_BULK_FILES),
        }),
      )
      .min(1),
  );

/** The parsed shape, so both processes and the renderer name one type. */
export type BulkTargets = z.infer<typeof BulkTargets>;

/**
 * The files a command runs on, one entry each, in the order they were picked:
 * an `all` command hands them to its program in that order (`{paths}`), which
 * BulkTargets, grouped by workspace, would lose across workspaces (#758). Gated
 * on the raw value as BulkTargets is.
 */
const CommandTargets = z
  .unknown()
  .refine(
    (raw) =>
      !Array.isArray(raw) ||
      (raw.length <= MAX_BULK_FILES && !hasOversizedWorkspaceId(raw)),
    { message: `too many files (max ${MAX_BULK_FILES})` },
  )
  .pipe(
    z
      .array(
        z.object({
          workspaceId: z.string().min(1).max(MAX_WORKSPACE_ID),
          fileId: z.number().int().positive(),
        }),
      )
      .min(1),
  );

export type CommandTargets = z.infer<typeof CommandTargets>;

/**
 * Whether the places beside the ids (placeOf) of a raw value fit: one a file,
 * and no more characters than MAX_AUTO_TAG_PLACE_CHARS in all. Read on the
 * raw value with the rest of the gate, so neither 5,000 four-kilobyte places
 * nor millions of empty ones are parsed before being refused.
 */
function placesFit(raw: unknown[]): boolean {
  let chars = 0;
  for (const group of raw) {
    const { fileIds, places } = (group ?? {}) as {
      fileIds?: unknown;
      places?: unknown;
    };
    if (!Array.isArray(places)) continue;
    if (!Array.isArray(fileIds) || places.length !== fileIds.length) {
      return false;
    }
    for (const place of places) {
      if (typeof place === "string") chars += place.length;
      if (chars > MAX_AUTO_TAG_PLACE_CHARS) return false;
    }
  }
  return true;
}

/** Files of one workspace, each with where the screen read it. */
const PlacedGroupShape = z.object({
  workspaceId: z.string().min(1).max(MAX_WORKSPACE_ID),
  fileIds: z.array(z.number().int().positive()).min(1).max(MAX_BULK_FILES),
  places: z.array(z.string().max(MAX_AUTO_TAG_PLACE)).max(MAX_BULK_FILES),
});
const onePlacePerFile = [
  (g: { fileIds: number[]; places: string[] }) =>
    g.places.length === g.fileIds.length,
  { message: "one place per file" },
] as const;

/**
 * Gated on the raw value as BulkTargets is, places included; the file count
 * is checked first, so the places a gate reads are bounded by it.
 */
const placedGate = <T extends z.ZodType>(target: T) =>
  z
    .unknown()
    .superRefine((raw, ctx) => {
      if (!Array.isArray(raw)) return;
      if (
        raw.length > MAX_BULK_FILES ||
        bulkTargetFileCount(raw) > MAX_BULK_FILES ||
        hasOversizedWorkspaceId(raw)
      ) {
        ctx.addIssue({
          code: "custom",
          message: `too many files (max ${MAX_BULK_FILES})`,
        });
      } else if (!placesFit(raw)) {
        ctx.addIssue({
          code: "custom",
          message: `one place a file, at most ${MAX_AUTO_TAG_PLACE_CHARS} characters in all`,
        });
      }
    })
    .pipe(target);

/**
 * BulkTargets whose groups each carry the tags their files receive, and where
 * the screen read each file. Gated on the raw value the same way, for the
 * same reason.
 */
const AutoTagAssignments = placedGate(
  z
    .array(
      PlacedGroupShape.extend({
        tags: z
          .array(z.string().min(1).max(MAX_TAG_NAME))
          .min(1)
          .max(MAX_AUTO_TAGS_PER_FILE),
      }).refine(...onePlacePerFile),
    )
    .min(1)
    // The cross product is what costs, and the file gate above does not
    // bound it: 5,000 files with 64 tags each is 320,000 statements.
    .refine(
      (groups) =>
        groups.reduce((n, g) => n + g.fileIds.length * g.tags.length, 0) <=
        MAX_AUTO_TAG_PAIRS,
      { message: `too many tags to attach (max ${MAX_AUTO_TAG_PAIRS})` },
    ),
);

/**
 * An array of at most `max` items whose length is checked on the raw value
 * first, like BulkTargets: a plain `.max()` only reports the excess after
 * every element has been validated, so an oversized payload would still cost
 * the main process a pass over all of it. Worth it where the cap runs to
 * thousands; a short list is fine with `.max()`.
 */
function boundedArray<T extends z.ZodType>(item: T, max: number) {
  return z
    .unknown()
    .refine((raw) => !Array.isArray(raw) || raw.length <= max, {
      message: `too many items (max ${max})`,
    })
    .pipe(z.array(item).max(max));
}

// Most file-mutating channels share the same (workspaceId, fileId) target.
const FileTarget = z.object({
  id: z.number(),
  workspaceId: z.string(),
});

export const ChannelInputs = {
  app_status: z.void(),
  library_merge_retry: z.void(),
  about_info: z.void(),
  workspace_stats: z.void(),
  workspaces_list: z.void(),
  workspace_add: z.void(),
  // Preload-only (PRELOAD_INVOKE_CHANNELS): the path of a folder dropped from
  // the OS. Bounded so a forged payload cannot hand main megabytes to stat.
  // An empty path (a File not backed by the filesystem) is let through to be
  // refused by the directory check, which reports it as "not a folder".
  workspace_add_path: z.object({ path: z.string().max(4096) }),
  workspace_remove: z.object({ id: z.string() }),
  workspace_reorder: z.object({ ids: z.array(z.string()) }),
  workspace_switch: z.object({ id: z.string() }),
  workspace_set_emoji: z.object({
    id: z.string(),
    emoji: z.string().nullable(),
  }),
  collection_create: z.object({
    name: z.string().min(1),
    emoji: z.string().optional(),
  }),
  collection_remove: z.object({ id: z.string() }),
  collection_reorder: z.object({ ids: z.array(z.string()) }),
  // Order of the FILES inside one collection (the "manual" sort). Distinct from
  // collection_reorder above, which orders the collections themselves.
  collection_reorder_items: z.object({
    collectionId: z.string(),
    items: z.array(
      z.object({ workspaceId: z.string(), fileId: z.number().int() }),
    ),
  }),
  collection_set_emoji: z.object({
    id: z.string(),
    emoji: z.string().nullable(),
  }),
  collection_rename: z.object({ id: z.string(), name: z.string().min(1) }),
  collection_add_file: FileTarget.extend({ collectionId: z.string() }),
  collection_remove_file: FileTarget.extend({ collectionId: z.string() }),
  // Membership for many files at once. Each collection change is its own
  // transaction, synced to disk, so adding a selection one file at a time would
  // mean one disk write per file. `op` names the direction rather than a boolean
  // flag, matching the collection_add_file / collection_remove_file vocabulary
  // this is the bulk form of.
  collection_set_membership: z.object({
    collectionId: z.string().min(1).max(MAX_WORKSPACE_ID),
    targets: BulkTargets,
    op: z.enum(["add", "remove"]),
  }),
  smart_collections_list: z.void(),
  // What an earlier version kept in the renderer's localStorage, moved in
  // once (see smartCollectionStore.ts).
  smart_collections_import: z.object({
    collections: z.array(SmartCollectionSchema),
    defaultId: z.string().nullable(),
  }),
  smart_collection_add: z.object({ collection: SmartCollectionSchema }),
  smart_collection_remove: z.object({ id: z.string() }),
  smart_collection_set_default: z.object({ id: z.string().nullable() }),
  // Renderer always sends an object; default-{} makes the schema tolerant of
  // future call sites that omit the arg entirely.
  scan_start: z
    .object({
      includeExcluded: z.boolean().optional(),
      rebuild: z.boolean().optional(),
    })
    .default({}),
  scan_cancel: z.object({ wsId: z.string().optional() }).default({}),
  scan_unreadable_workspaces: z.void(),
  files_search: z.object({ query: SearchQuerySchema }),
  files_random: z
    .object({
      query: SearchQuerySchema.optional(),
      // Files Discovery already dealt this session, to make them less likely.
      shown: z
        .array(
          z.object({
            workspaceId: z.string().max(MAX_WORKSPACE_ID),
            fileId: z.number().int(),
          }),
        )
        .max(DISCOVER_SHOWN_MAX)
        .optional(),
      // Absent means "forgotten", the weighted order.
      order: z.enum(DISCOVER_ORDERS).optional(),
    })
    .default({}),
  folders_list: z.object({
    workspaceId: z.string().min(1).max(MAX_WORKSPACE_ID),
    path: FolderPathSchema,
  }),
  // Expands selected folder cards into their files for a bulk edit. The cap is
  // on how many folders one call names, not on files: the row budget is applied
  // by the query (MAX_BULK_FILES + 1), past which the edit is refused anyway.
  folder_files: z.object({
    workspaceId: z.string().min(1).max(MAX_WORKSPACE_ID),
    paths: z
      .array(FolderPathSchema)
      .min(1)
      .max(MAX_FOLDER_FILES_PATHS)
      .refine((paths) => new Set(paths).size === paths.length, {
        message: "duplicate folder path",
      }),
  }),
  // The whole graph for the active target in one call; cursor / limit / folder
  // in the query are ignored (the graph does not page and has no folder view).
  graph_build: z.object({
    query: SearchQuerySchema,
    maxFiles: z.number().int().min(1).max(GRAPH_MAX_FILES_HARD).optional(),
  }),
  graph_layout_get: z.object({
    scope: GraphScopeSchema,
    dims: GraphDimsSchema.optional(),
  }),
  graph_layout_set: z
    .object({
      scope: GraphScopeSchema,
      dims: GraphDimsSchema.optional(),
      keys: boundedArray(GraphNodeKeySchema, GRAPH_LAYOUT_MAX_NODES),
      xy: boundedArray(z.number(), GRAPH_LAYOUT_MAX_NODES * 3),
    })
    .refine((v) => v.xy.length === v.keys.length * (v.dims ?? 2), {
      message: "xy must hold one number per dimension per key",
    }),
  // Per-day counts for the heatmap, over the files the query matches; cursor /
  // limit and the metric's own date range in the query are ignored.
  activity_days: z
    .object({
      query: SearchQuerySchema,
      metric: ActivityMetricSchema,
      from: DaySchema,
      to: DaySchema,
    })
    .refine(
      (v) => {
        const from = parseDay(v.from);
        const to = parseDay(v.to);
        if (!from || !to) return false;
        const span = daySpan(from, to);
        return span >= 1 && span <= ACTIVITY_MAX_DAYS;
      },
      { message: "from must not be after to, nor the range too long" },
    ),
  // Per-day counts for the timeline, over the files the query matches;
  // cursor / limit and the sort are ignored.
  timeline_counts: z.object({
    query: SearchQuerySchema,
    axis: TimelineAxisSchema,
  }),
  file_get: FileTarget,
  file_download_origin: FileTarget,
  file_photo_details: FileTarget,
  file_subtitles: FileTarget.extend({
    track: z.number().int().nonnegative(),
    windowStart: z.number().int().nonnegative().max(31_536_000),
  }),
  file_set_rating: FileTarget.extend({ rating: z.number() }),
  file_set_favorite: FileTarget.extend({ favorite: z.boolean() }),
  // The whole note as Markdown; null (or text that is only whitespace) removes it.
  file_set_note: FileTarget.extend({
    note: z.string().max(NOTE_MAX_MARKDOWN).nullable(),
  }),
  file_delete_from_index: FileTarget,
  file_record_play: FileTarget.extend({
    via: z.enum(["browser", "external"]),
    position: z.number().optional(),
  }),
  // Where playback of a file stands. `duration` is the player's own (the DB
  // value can be missing); `urgent` asks for the write to land now rather than
  // be coalesced with the next few (pause, seek, close — see PositionWriter).
  file_save_position: FileTarget.extend({
    // Bounded at a week: no media is longer, and an absurd value would
    // otherwise be stored and handed to the stream server as `?t=`.
    position: z.number().finite().min(0).max(MAX_MEDIA_SEC),
    duration: z
      .number()
      .finite()
      .positive()
      .max(MAX_MEDIA_SEC)
      .nullable()
      .optional(),
    ended: z.boolean().optional(),
    urgent: z.boolean().optional(),
  }),
  history_list: z.object({ query: HistoryQuerySchema.optional() }).default({}),
  duplicates_list: z.void(),
  missing_files_list: z.void(),
  missing_files_purge: z.object({ targets: BulkTargets }),
  history_clear: z.void(),
  // A name being created, so it is capped at MAX_TAG_NAME — same as
  // tag_rename's `to`, and unlike TagRefSchema, which only addresses one.
  file_add_tag: FileTarget.extend({
    name: z.string().min(1).max(MAX_TAG_NAME),
  }),
  file_remove_tag: FileTarget.extend({ tagId: z.number() }),
  // One edit over many files, grouped by workspace because a file id only
  // means something inside its own database — the "All" view routinely sends
  // several groups. Tags are addressed by NAME rather than by id for the same
  // reason: the same tag is a different row in every database.
  files_bulk_tag: z
    .object({
      targets: BulkTargets,
      /** Manual tag names to attach to every target. Created where missing. */
      add: z.array(z.string().min(1).max(MAX_TAG_NAME)).max(MAX_BULK_TAG_NAMES),
      /** Manual tag names to detach from every target. Unknown names are no-ops. */
      remove: z
        .array(z.string().min(1).max(MAX_TAG_NAME))
        .max(MAX_BULK_TAG_NAMES),
    })
    // MAX_BULK_TAG_NAMES is a budget for the call, not for each list: the cost
    // that matters is the cross product of files and names, and the dialog
    // counts its staged additions and removals together against the same
    // number.
    .refine((v) => v.add.length + v.remove.length <= MAX_BULK_TAG_NAMES, {
      message: `too many tag names (max ${MAX_BULK_TAG_NAMES})`,
    }),
  // Favorite and rating over a whole selection. One channel because both live in
  // the same file_meta row and one upsert writes them: either may be omitted,
  // and a call that sets both is reported as both.
  files_bulk_meta: z
    .object({
      targets: BulkTargets,
      favorite: z.boolean().optional(),
      /** 0 clears the rating, matching the per-file control. */
      rating: z.number().int().min(0).max(5).optional(),
    })
    .refine((v) => v.favorite !== undefined || v.rating !== undefined, {
      message: "nothing to set",
    }),
  // The selection read again after a bulk edit, by the same per-workspace
  // targets the edit was sent with (and so under the same cap).
  files_by_ids: z.object({ targets: BulkTargets }),
  tags_list: z.object({
    workspaceId: z.string(),
    prefix: z.string(),
    limit: z.number().optional(),
  }),
  // The tag-catalog channels take no workspaceId: scope comes from the active
  // view (like duplicates_list), and tags are addressed by name because ids are
  // per-database and meaningless across the "All" view.
  // The whole library on request: the search box completes a tag from every
  // workspace, so a tag held elsewhere can be found and said to be elsewhere.
  tags_list_all: z.object({ allWorkspaces: z.boolean() }).optional(),
  ext_list_all: z.void(),
  tag_rename: z.object({
    from: TagRefSchema,
    /** New plain name; the namespace is always "" since only manual tags are editable. */
    to: z.string().min(1).max(MAX_TAG_NAME),
  }),
  // Both operand lists are bounded by the catalog they are picked from: the
  // screen can select every row it shows, and it never shows more than
  // MAX_TAG_LIST. Each element resolves with its own synchronous query, so an
  // unbounded array is a way to stall the main process from the renderer side.
  tag_merge: z.object({
    from: z.array(TagRefSchema).min(1).max(MAX_TAG_LIST),
    // Also a reference, not a new name: the merge dialog only ever targets a tag
    // from the selection. Main may still have to create it in a database that
    // does not hold it yet, which is why the "All" view can merge at all.
    into: TagRefSchema,
  }),
  tag_delete: z.object({
    tags: z.array(TagRefSchema).min(1).max(MAX_TAG_LIST),
  }),
  bookmark_add: FileTarget.extend({ sec: z.number() }),
  bookmark_remove: FileTarget.extend({ bookmarkId: z.number() }),
  thumb_set_offset: FileTarget.extend({ sec: z.number().nullable() }),
  frame_export: FileTarget.extend({ sec: z.number().finite().min(0) }),
  open_external: FileTarget,
  open_folder: FileTarget,
  drag_files: BulkTargets,
  // Run a command on files (#713). Only its id crosses: what it runs is the
  // main process's own definition, never something the renderer sends.
  command_run: z.object({
    commandId: z.string().min(1).max(100),
    targets: CommandTargets,
    // The commands.json reading the confirmation was made from
    // (command_preview); a run from another is refused.
    revision: z.number().int().nonnegative(),
  }),
  command_cancel: z.object({ jobId: z.string().min(1).max(100) }),
  command_jobs: z.void(),
  commands_list: z.void(),
  // The file a finished job wrote, shown in the OS file manager.
  command_job_reveal: z.object({ jobId: z.string().min(1).max(100) }),
  // What a run would write, for the user to confirm first (#745).
  command_preview: z.object({
    commandId: z.string().min(1).max(100),
    targets: CommandTargets,
  }),
  // commands.json, opened in the user's editor or shown in the file manager;
  // created empty first when there is none.
  commands_file_open: z.void(),
  commands_file_reveal: z.void(),
  // A built-in command copied into commands.json. Only its id and the name
  // to give the copy cross: what the copy runs is the built-in's definition.
  command_copy_builtin: z.object({
    commandId: z.string().min(1).max(100),
    name: z.string().min(1).max(200),
  }),
  // A folder of the folder view, opened in the OS file manager.
  folder_open_in_file_manager: z.object({
    workspaceId: z.string().min(1).max(MAX_WORKSPACE_ID),
    path: FolderPathSchema,
  }),
  // A folder of the folder view, its absolute path onto the clipboard.
  folder_copy_path: z.object({
    workspaceId: z.string().min(1).max(MAX_WORKSPACE_ID),
    path: FolderPathSchema,
  }),
  copy_file_path: FileTarget,
  open_url: z.object({ url: z.string() }),
  open_devtools: z.void(),
  window_close: z.void(),
  window_minimize: z.void(),
  window_toggle_maximize: z.void(),
  window_state: z.void(),
  // A double click on the custom title bar, on macOS only: there the drag
  // region still gets the click, and main applies the system's choice.
  window_title_bar_double_click: z.void(),
  // Where the title bar leaves room for macOS's traffic lights, in the
  // window's coordinates (macOS only; elsewhere the call does nothing).
  window_set_button_position: z.object({
    x: z.number().int().min(0).max(100_000),
    y: z.number().int().min(0).max(100_000),
  }),
  // Shows or hides macOS's traffic lights (macOS only; elsewhere the title
  // bar draws its own buttons, or none).
  window_set_button_visibility: z.boolean(),
  // Update check (GitHub Releases). `force` bypasses the throttle used by the
  // background/startup check (manual "check now" button always hits the network).
  update_check: z.object({ force: z.boolean().optional() }).default({}),
  update_get_settings: z.void(),
  update_set_auto_check: z.object({ enabled: z.boolean() }),
  update_ignore: z.object({ version: z.string() }),
  crash_reports_list: z.void(),
  // Report ids are the detection time in ms (crashReports.ts).
  crash_report_delete: z.object({ id: z.string().regex(/^\d+$/) }),
  crash_reports_open_folder: z.void(),
  auto_tag_get: z.void(),
  auto_tag_set: z.object({ config: AutoTagConfigSchema }),
  auto_tag_files: z.void(),
  auto_tag_apply: z.object({
    assignments: AutoTagAssignments,
    // The undoIds of the earlier calls of the same apply: kept until it ends.
    keep: z.array(z.string().max(64)).max(256).optional(),
  }),
  // files_bulk_tag for the auto-tagging screen, on the files still where the
  // screen read them (see placeOf). One difference: a name to remove takes
  // off every spelling of that tag in each workspace (see manualSpellings).
  auto_tag_edit: z
    .object({
      targets: placedGate(
        z.array(PlacedGroupShape.refine(...onePlacePerFile)).min(1),
      ),
      add: z.array(z.string().min(1).max(MAX_TAG_NAME)).max(MAX_BULK_TAG_NAMES),
      remove: z
        .array(z.string().min(1).max(MAX_TAG_NAME))
        .max(MAX_BULK_TAG_NAMES),
    })
    .refine((v) => v.add.length + v.remove.length <= MAX_BULK_TAG_NAMES, {
      message: `too many tag names (max ${MAX_BULK_TAG_NAMES})`,
    }),
  auto_tag_undo: z.object({ undoIds: z.array(z.string().max(64)).max(256) }),
  auto_tag_reapply: z.void(),
  logo_get: z.void(),
  logo_set: z.object({ logo: LogoIdSchema }),
  logo_images: z.void(),
  home_settings_get: z.void(),
  home_settings_set: HomeSettingsSchema.partial(),
  home_layout_get: z.void(),
  home_layout_set: HomeLayoutSchema.nullable(),
  note_template_get: z.void(),
  // The whole template as Markdown; text that is only whitespace clears it.
  note_template_set: z.object({
    template: z.string().max(NOTE_MAX_MARKDOWN),
  }),
  scan_exclusions_get: z.void(),
  // Each pattern must compile (patternError); main checks again on save.
  scan_exclusions_set_patterns: z.object({
    patterns: z.array(ExclusionPatternSchema).max(MAX_EXCLUSION_PATTERNS),
  }),
  scan_exclusions_folders: z.object({
    workspaceId: z.string().min(1).max(MAX_WORKSPACE_ID),
  }),
  // Not the root: that would leave nothing to scan.
  scan_exclusions_add_folder: z.object({
    workspaceId: z.string().min(1).max(MAX_WORKSPACE_ID),
    path: FolderPathSchema.refine((p) => p !== ROOT_FOLDER, {
      message: "the workspace root cannot be excluded",
    }),
  }),
  // Both in one save: the edit dialog's staged changes all go, or none do.
  scan_exclusions_update_folders: z.object({
    workspaceId: z.string().min(1).max(MAX_WORKSPACE_ID),
    add: z
      .array(
        FolderPathSchema.refine((p) => p !== ROOT_FOLDER, {
          message: "the workspace root cannot be excluded",
        }),
      )
      .max(MAX_EXCLUDED_FOLDERS),
    remove: z.array(FolderPathSchema).max(MAX_EXCLUDED_FOLDERS),
  }),
  scan_exclusions_pick_folder: z.object({
    workspaceId: z.string().min(1).max(MAX_WORKSPACE_ID),
  }),
  // Must compile (patternError); main checks.
  scan_exclusions_preview: z.object({ pattern: ExclusionPatternSchema }),
  custom_css_get: z.void(),
  custom_css_set_enabled: z.object({ enabled: z.boolean() }),
  custom_css_open: z.void(),
  remote_access_get: z.void(),
  remote_access_set: z.object({
    enabled: z.boolean().optional(),
    port: z.number().int().min(1024).max(65535).optional(),
    shareAll: z.boolean().optional(),
    sharedWorkspaceIds: z.array(z.string().max(64)).max(1000).optional(),
    tailscaleCert: z.boolean().optional(),
    playbackControl: z.boolean().optional(),
  }),
  remote_tailscale_check: z.void(),
  remote_pairing_start: z.void(),
  remote_peer_code_start: z.void(),
  remote_open_codes: z.void(),
  remote_device_revoke: z.object({ id: z.string() }),
  remote_theme_report: RemoteThemeReportSchema,
  remote_resume_report: z.boolean(),
  remote_playback_report: PlaybackReportSchema,
  peers_get: z.void(),
  peers_set_enabled: z.object({ enabled: z.boolean() }),
  // A PC code is a few hundred characters; the cap only bounds the payload.
  peer_code_inspect: z.object({ code: z.string().max(4096) }),
  peer_add: z.object({
    code: z.string().max(4096),
    thisName: z.string().min(1).max(64),
    replaceId: z.string().max(64).optional(),
  }),
  // Trimmed and checked (1–64 characters) by the handler.
  peer_rename: z.object({ id: z.string().max(64), name: z.string().max(256) }),
  peer_remove: z.object({ id: z.string().max(64) }),
  peer_check: z.object({ id: z.string().max(64) }),
  peer_set_collapsed: z.object({
    id: z.string().max(64),
    collapsed: z.boolean(),
  }),
  // `name` only seeds the save dialog's file name; main reduces it to a base name.
  peer_file_download: z.object({
    workspaceId: z.string().max(MAX_WORKSPACE_ID),
    fileId: z.number().int().positive(),
    name: z.string().max(255),
  }),
  css_themes_get: z.void(),
  // A plain file name inside the themes directory, or null for none. Main
  // also checks that it is one of the listed files before reading it.
  css_theme_select: z.object({
    file: z
      .string()
      .max(255)
      .regex(/^[^/\\]+\.css$/)
      .refine((f) => f !== "." && f !== "..")
      .nullable(),
  }),
  css_themes_open_folder: z.void(),
  pets_list: z.void(),
  pets_open_folder: z.void(),
} as const satisfies Record<InvokeChannel, z.ZodTypeAny>;

type ChannelInputKeys = keyof typeof ChannelInputs;
type AssertChannelInputsMatch =
  Exclude<InvokeChannel, ChannelInputKeys> extends never
    ? Exclude<ChannelInputKeys, InvokeChannel> extends never
      ? true
      : [
          "ChannelInputs has keys not listed in INVOKE_CHANNELS",
          Exclude<ChannelInputKeys, InvokeChannel>,
        ]
    : [
        "INVOKE_CHANNELS / PRELOAD_INVOKE_CHANNELS missing from ChannelInputs",
        Exclude<InvokeChannel, ChannelInputKeys>,
      ];
type Expect<T extends true> = T;

export type ChannelName =
  Expect<AssertChannelInputsMatch> extends true
    ? keyof typeof ChannelInputs
    : never;
export type ChannelInput<C extends ChannelName> = z.infer<
  (typeof ChannelInputs)[C]
>;

/**
 * What registering a workspace did. `existing` means the folder was already
 * registered and was only switched to; `notDirectory` means a dropped path was
 * refused because it is not a directory (or no longer exists).
 */
export interface WorkspaceAddResult {
  /**
   * A folder was registered or, when `existing`, switched to: either way the
   * active workspace changed and a scan may have started. False when nothing
   * happened (the picker was cancelled, or a dropped path was refused).
   */
  added: boolean;
  id?: string;
  scanJobId?: string;
  existing?: boolean;
  notDirectory?: boolean;
}

// Return types per channel. Adding a channel here forces both the handler
// signature and the renderer client wrapper to match.
export interface ChannelOutputs {
  app_status: AppStatus;
  library_merge_retry: void;
  about_info: AboutInfo;
  workspace_stats: WorkspaceStats;
  workspaces_list: WorkspacesList;
  workspace_add: WorkspaceAddResult;
  workspace_add_path: WorkspaceAddResult;
  workspace_remove: void;
  workspace_reorder: void;
  workspace_switch: void;
  workspace_set_emoji: void;
  collection_create: UserCollection;
  collection_remove: void;
  collection_reorder: void;
  collection_reorder_items: void;
  collection_set_emoji: void;
  collection_rename: void;
  collection_add_file: void;
  collection_remove_file: void;
  /** Files whose membership actually changed (already-members are not counted). */
  collection_set_membership: { changed: number };
  /** `needsImport` until localStorage's have been moved in (smart_collections_import). */
  smart_collections_list: StoredSmartCollections & { needsImport: boolean };
  smart_collections_import: StoredSmartCollections;
  smart_collection_add: StoredSmartCollections;
  smart_collection_remove: StoredSmartCollections;
  smart_collection_set_default: StoredSmartCollections;
  scan_start: string;
  scan_cancel: void;
  /** Workspaces whose last scan could not read their folder (#313). */
  scan_unreadable_workspaces: string[];
  files_search: SearchResult;
  files_random: FileRow[];
  folders_list: FolderListing;
  folder_files: FolderFilesResult;
  graph_build: GraphPayload;
  /** The cached positions of the scope, or null when there are none usable. */
  graph_layout_get: { keys: string[]; xy: number[] } | null;
  graph_layout_set: void;
  activity_days: ActivityDays;
  timeline_counts: TimelineCounts;
  file_get: FileDetail | null;
  file_download_origin: DownloadOriginEntry[];
  /** Null for a file that is not an image. */
  file_photo_details: PhotoDetailsResult | null;
  file_subtitles: SubtitleCue[];
  file_set_rating: void;
  file_set_favorite: void;
  file_set_note: void;
  file_delete_from_index: { id: number; relPath: string };
  file_record_play: void;
  file_save_position: void;
  history_list: HistoryPage;
  duplicates_list: DuplicatesResult;
  missing_files_list: MissingFilesResult;
  /** How many files were removed: ones that came back, and every file of a
   *  workspace being scanned, are skipped. */
  missing_files_purge: { removed: number };
  history_clear: void;
  file_add_tag: number;
  file_remove_tag: void;
  // `files` counts the rows actually edited; `skipped` counts targets whose
  // file row was gone by the time the write ran (deleted or re-scanned away),
  // which is not an error. `added`/`removed` are (file, tag) pairs that really
  // changed, so re-applying a tag every file already has reports 0.
  files_bulk_tag: {
    files: number;
    skipped: number;
    added: number;
    removed: number;
  };
  // `files` counts the rows written; `skipped` those whose file row was gone by
  // the time the write ran. Unlike the tag counters these do not detect churn:
  // setting a flag to what it already was is a write, and the UI has nothing to
  // say about the difference.
  files_bulk_meta: { files: number; skipped: number };
  // List rows (tags attached) for the targets that still exist. A target whose
  // file row is gone is left out rather than reported: its absence is the
  // answer.
  files_by_ids: FileRow[];
  tags_list: string[];
  tags_list_all: TagList;
  // The extensions of every workspace's files, for `ext:` (#731).
  ext_list_all: ExtList;
  // The counters below are summed over the databases in scope, so in the "All"
  // view a tag present in three workspaces reports removedTags: 3 for one
  // logical tag, and a file shared between workspaces is counted once per
  // database. They are progress feedback, not identities.
  /** merged=true when the new name already existed and the rename escalated to a merge. */
  tag_rename: { merged: boolean; affectedFiles: number };
  tag_merge: { affectedFiles: number };
  tag_delete: { removedTags: number; affectedFiles: number };
  bookmark_add: SceneBookmark | null;
  bookmark_remove: void;
  thumb_set_offset: { ok: boolean; thumbOffsetSec: number | null };
  // saved=false means the user canceled the save dialog (not an error);
  // extraction failures reject instead.
  frame_export: { saved: boolean; path: string | null };
  open_external: void;
  open_folder: void;
  drag_files: void;
  command_run: { jobIds: string[] };
  command_cancel: void;
  command_jobs: CommandJob[];
  commands_list: CommandsState;
  command_job_reveal: void;
  command_preview: CommandPreview;
  commands_file_open: void;
  commands_file_reveal: void;
  command_copy_builtin: { id: string };
  folder_open_in_file_manager: void;
  folder_copy_path: void;
  copy_file_path: void;
  open_url: void;
  open_devtools: boolean;
  window_close: void;
  window_minimize: void;
  window_toggle_maximize: void;
  window_state: WindowState;
  window_title_bar_double_click: void;
  window_set_button_position: void;
  window_set_button_visibility: void;
  // null when the check could not reach GitHub (offline / rate-limited).
  update_check: UpdateInfo | null;
  update_get_settings: UpdateSettings;
  update_set_auto_check: void;
  update_ignore: void;
  crash_reports_list: CrashReport[];
  crash_report_delete: void;
  crash_reports_open_folder: void;
  auto_tag_get: AutoTagConfig;
  auto_tag_set: void;
  // Files of every workspace (a sample when there are more than the cap).
  auto_tag_files: AutoTagLibrary;
  auto_tag_apply: AutoTagApplyResult;
  // As files_bulk_tag; `skipped` also counts the files no longer where the
  // screen read them, which `moved` counts alone.
  auto_tag_edit: {
    files: number;
    skipped: number;
    moved: number;
    added: number;
    removed: number;
  };
  // Pairs removed. Handles the session no longer holds are no-ops.
  auto_tag_undo: number;
  // Runs the conditions over every file of every workspace and attaches
  // what they give.
  auto_tag_reapply: { files: number; added: number };
  logo_get: LogoId;
  home_settings_get: HomeSettings;
  // Echoes what was stored, so the switches show what main kept.
  home_settings_set: HomeSettings;
  // Null while the default modules are in place.
  home_layout_get: HomeLayout | null;
  home_layout_set: void;
  // The Markdown a new note starts from, "" for none (#345).
  note_template_get: string;
  // Echoes the stored template, so the renderer caches what main kept.
  note_template_set: string;
  // Echoes the applied variant so the renderer can settle on main's value.
  logo_set: LogoId;
  // The in-app logo of each variant, as a data URL. The bitmaps come from
  // startApp()'s options, so the renderer cannot bundle them.
  logo_images: Record<LogoId, string>;
  scan_exclusions_get: ScanExclusionsState;
  // Returns the state saved; the files the new patterns cover are hidden by
  // the time it does.
  scan_exclusions_set_patterns: ScanExclusionsState;
  scan_exclusions_folders: ExcludedFolders;
  // Returns the folders saved; the files the new one holds are hidden by the
  // time it does.
  scan_exclusions_add_folder: ExcludedFolders;
  // Returns the folders saved. What the added ones hold is hidden by the time
  // it does; the files of the removed ones come back at the next scan.
  scan_exclusions_update_folders: ExcludedFolders;
  // Only picks: the folder is excluded when the renderer adds it.
  scan_exclusions_pick_folder: PickedFolder;
  // What a pattern would hide, before it is saved; nothing is written.
  scan_exclusions_preview: PatternPreview;
  custom_css_get: CustomCssState;
  // Returns the state after the switch, so the renderer applies (or drops)
  // the stylesheet without a second round trip.
  custom_css_set_enabled: CustomCssState;
  // Creates the file from a template when it does not exist, then opens it.
  custom_css_open: void;
  remote_access_get: RemoteAccessState;
  // Saves, applies (binds or unbinds) and returns the state after.
  remote_access_set: RemoteAccessState;
  // Asks Tailscale for the certificate again (only while it and remote access
  // are on) and returns the state after.
  remote_tailscale_check: RemoteAccessState;
  // Throws while the feature is off or nothing is listening.
  remote_pairing_start: RemotePairing;
  // Throws like remote_pairing_start.
  remote_peer_code_start: RemotePeerCode;
  remote_open_codes: RemoteOpenCodes;
  // Also cuts the device's open connections.
  remote_device_revoke: RemoteAccessState;
  // The desktop's resolved theme colors; main keeps the last valid report for phones.
  remote_theme_report: void;
  // Whether files start where they were left, which a phone follows.
  remote_resume_report: void;
  // What the desktop plays now (#851); main keeps the last report for phones.
  remote_playback_report: void;
  peers_get: PeersState;
  // On: starts checking the peers. Off: stops, and leaves a peer's workspace.
  // The stored peers stay either way.
  peers_set_enabled: PeersState;
  peer_code_inspect: PeerCodeInspection;
  // Throws while connecting to other PCs is off.
  peer_add: PeerAddResult;
  // Throws unless the trimmed name is 1–64 characters.
  peer_rename: PeersState;
  // Leaves the peer's workspace first when it is the active one.
  peer_remove: PeersState;
  // Resolves once the check is done.
  peer_check: PeersState;
  peer_set_collapsed: PeersState;
  // Saves the host's file where a save dialog says; `saved` is false when the
  // dialog was cancelled. Throws when the workspace is not a stored peer's,
  // the peer is not connected, or the transfer fails (nothing is left behind).
  peer_file_download: { saved: boolean };
  css_themes_get: CssThemesState;
  // Returns the state after the switch, so the renderer applies it at once.
  css_theme_select: CssThemesState;
  // Creates the folder when it does not exist, then opens it.
  css_themes_open_folder: void;
  pets_list: PetEntry[];
  // Creates <userData>/pets when it does not exist, then opens it.
  pets_open_folder: void;
}

type ChannelOutputKeys = keyof ChannelOutputs;
type AssertChannelOutputsMatch =
  Exclude<InvokeChannel, ChannelOutputKeys> extends never
    ? Exclude<ChannelOutputKeys, InvokeChannel> extends never
      ? true
      : [
          "ChannelOutputs has keys not listed in INVOKE_CHANNELS",
          Exclude<ChannelOutputKeys, InvokeChannel>,
        ]
    : [
        "INVOKE_CHANNELS / PRELOAD_INVOKE_CHANNELS missing from ChannelOutputs",
        Exclude<InvokeChannel, ChannelOutputKeys>,
      ];

/** Static app/runtime info for the About section (Settings). */
export interface AboutInfo {
  /** App version (app.getVersion(), e.g. "0.1.0"). */
  version: string;
  /** Bundled runtime versions (process.versions.*). */
  electron: string;
  chrome: string;
  node: string;
}

/** What the settings screen's update section shows: the user's preferences
 *  (persisted in main's settings) and where to read about the latest release. */
export interface UpdateSettings {
  /** Whether the app checks for updates on startup. */
  autoCheck: boolean;
  /** Version the user chose to skip ("don't notify me about this one"), if any. */
  ignoredVersion: string | null;
  /** The latest release's page on GitHub, in the repository the app checks. */
  latestReleaseUrl: string;
}
/** The scan exclusions (#282) the settings screen edits. */
export interface ScanExclusionsState {
  /** The patterns for every workspace. */
  patterns: ExclusionPattern[];
}

/**
 * A folder the user picked to exclude: one inside the workspace, or why
 * there is none. "outside" is also the workspace root itself.
 */
export type PickedFolder =
  | { status: "picked"; path: string; absPath: string }
  | { status: "canceled" }
  | { status: "outside" };

/**
 * The listed files a pattern covers in every workspace: how many, and the
 * first of them. "timedOut" when the pattern did not finish in the worker.
 * Two workspaces where one holds the other count a file in both twice.
 */
export type PatternPreview =
  | {
      status: "done";
      total: number;
      files: {
        /** The workspace's folder name. */
        workspace: string;
        /** Relative to the workspace root, "/"-separated. */
        path: string;
        absPath: string;
      }[];
    }
  | { status: "timedOut" }
  /** A newer preview was asked for before this one was through. */
  | { status: "superseded" };

/** The folders a workspace's scans leave out. */
export interface ExcludedFolders {
  folders: {
    /** Relative to the workspace root, "/"-separated. */
    path: string;
    /**
     * The folder on disk, in the OS's form: what is shown, since the path
     * alone reads like any folder of that name, which it does not cover.
     */
    absPath: string;
    /** Whether it is a folder on disk now: false once it is renamed or gone. */
    found: boolean;
  }[];
}

/** The user stylesheet: whether it is on, where it lives, and what it holds. */
export interface CustomCssState {
  enabled: boolean;
  /** Absolute path of custom.css, shown so the user knows where to look. */
  path: string;
  /** File contents; null while disabled or when the file does not exist. */
  css: string | null;
}

/** One file in <userData>/themes. */
export interface CssThemeEntry {
  /** File name inside the themes directory, e.g. "cyberpunk.css". */
  file: string;
  /** From a leading `@name` comment, else the file name without .css. */
  name: string;
}

/** CSS theme files the user can pick, and the picked one's contents. */
export interface CssThemesState {
  /** Sorted by display name. */
  themes: CssThemeEntry[];
  /** The picked file, or null for none (also while the file is missing). */
  selected: string | null;
  /** Contents of the picked file; null when none is picked. */
  css: string | null;
  /** Absolute path of the themes folder. */
  dir: string;
}

/** The main window's state the custom title bar draws from (window_state,
 *  and the window:state event whenever it changes). */
export interface WindowState {
  maximized: boolean;
  fullScreen: boolean;
}

/** Payload of the custom-css:changed event. */
export interface CustomCssChanged {
  css: string | null;
}
export type ChannelOutput<C extends ChannelName> =
  Expect<AssertChannelOutputsMatch> extends true ? ChannelOutputs[C] : never;

// The only channels a paired phone can reach, and the scrubbing around them.
// Each entry is read-only unless marked `write`: the few edits a phone (never a
// paired PC) can make to a file in one of this host's shared workspaces, and the
// record of what it opens and plays there.
// An entry is bound to one shared workspace, or, for a channel
// marked `all`, to ALL_ID: every shared workspace at once, offered only while
// two or more are shared, or to `collection:<id>`: a host collection's files
// inside the shared workspaces. Anything not in REMOTE_CHANNELS is unreachable.
// Outputs are re-parsed through a schema that drops host-only keys (absPath),
// then scanned for any leaked host path.
// The channels marked `control` drive this PC's playback (#851): for phones
// only, and only while the host allows it in its settings.
// A phone (never a paired PC) may also name a `remote:` workspace of a PC this
// host is connected to, within the host's share setting; such a call is relayed
// through the peer router and its answer scrubbed as a local one.
import type { ZodType } from "zod";
import { z } from "zod";
import { Core } from "../core/index.js";
import log from "../core/logger.js";
import type { PositionWriter } from "../core/positionWriter.js";
import * as q from "../core/queries.js";
import type { QueryWorkerClient } from "../core/queryWorkerClient.js";
import type { Workspaces } from "../core/workspaces.js";
import type { UserCollectionConfig } from "../core/collectionStore.js";
import type { OrderedRef } from "../core/crossWorkspace.js";
import { collectionRefs, sharedCollections } from "./shared.js";
import { queryTargets } from "../ipc/helpers.js";
import { subtitleCues } from "../ipc/subtitles.js";
import { photoDetailsOf } from "../core/photoDetails.js";
import { ChannelInputs } from "../../shared/ipc/channels.js";
import {
  ActivityDaysSchema,
  type ActivityDays,
} from "../../shared/ipc/activity.js";
import {
  TimelineCountsSchema,
  type TimelineCounts,
} from "../../shared/ipc/timeline.js";
import {
  GRAPH_MAX_FILES,
  GraphPayloadSchema,
  type GraphPayload,
} from "../../shared/ipc/graph.js";
import { MAX_BULK_FILES } from "../../shared/tags.js";
import {
  ALL_ID,
  WATCH_LATER_ID,
  collectionIdOf,
  parseRemoteWorkspaceId,
} from "../../shared/workspaceIds.js";
import type { ChannelName } from "../../shared/ipc/channels.js";
import { peerTargetShared } from "./peerShare.js";
import {
  FileDetailSchema,
  FileRowSchema,
  MAX_PAGE_SIZE,
  PhotoDetailsResultSchema,
  SubtitleCueSchema,
  TagListSchema,
  WorkspaceStatsSchema,
  type FileRow,
  type TagList,
  type WorkspaceStats,
  RemoteCssSchema,
  RemoteThemesSchema,
  type RemoteCss,
  type RemoteThemes,
  SearchResultSchema,
  UserCollectionSchema,
  WorkspaceInfoSchema,
  type SearchResult,
  DuplicatesResultSchema,
  HistoryPageSchema,
  MissingFilesResultSchema,
  SharedPeerSchema,
  type SharedPeer,
  type DuplicatesResult,
  type FileMetaChanged,
  type HistoryPage,
  type MissingFilesResult,
  PlaybackCommandSchema,
  PlaybackStateSchema,
  type PlaybackCommand,
  type PlaybackState,
  RemoteHomeSchema,
  SAVED_QUERY_PREFIX,
  type RemoteHome,
  type RemotePlaybackCommandEvent,
} from "../../shared/ipc/schema.js";

export interface RemoteDeps {
  ws: Pick<Workspaces, "byId" | "list">;
  queryClient: Pick<QueryWorkerClient, "run">;
  /** The last theme the desktop reported, or null before any report. */
  theme: () => RemoteThemes | null;
  /** The desktop's CSS theme and custom.css, or null before any report. */
  css: () => RemoteCss | null;
  /** The desktop's Home, with every smart collection; what a phone gets of it
   *  is filtered per call. */
  home: () => RemoteHome;
  /** The app logo picked on the desktop, as a PNG data URL. */
  logo: () => string;
  /** Whether a scan of the workspace is running or queued. */
  isScanning: (workspaceId: string) => boolean;
  /** The host's collections with all their items; filtered per call. */
  collections: () => UserCollectionConfig[];
  /** The PCs this host is connected to, as a phone may see and reach them. */
  peers: {
    /** Within the share setting, and empty while peers are off; read per call. */
    shared(): SharedPeer[];
    /** Relays a call to the PC `remoteId` names; rejects when it cannot. */
    forward(
      channel: ChannelName,
      remoteId: string,
      input: unknown,
    ): Promise<unknown>;
  };
  /** What a phone's edit does beyond the workspace DB. */
  edits: {
    /** Adds the file to Watch Later or takes it off, and tells the window. */
    setWatchLater: (workspaceId: string, id: number, on: boolean) => void;
    /** Takes a played file off Watch Later, and tells the window if it was on. */
    played: (workspaceId: string, id: number) => void;
    /** Tells the window what was changed or recorded. */
    metaChanged: (change: FileMetaChanged) => void;
  };
  /** The desktop's own, so that a clear of the history holds nothing back. */
  positions: PositionWriter;
  /** This PC's name (its host name), for the phone to say which PC it is. */
  hostName: () => string;
  /** The desktop's playback (playback.ts). */
  playback: {
    /** Whether phones may control it; read per call. */
    allowed(): boolean;
    /** Null while the desktop has no renderer to ask. */
    state(shared: readonly string[]): PlaybackState | null;
    /** The seq it was sent at; null while the desktop has no renderer. */
    command(
      command: RemotePlaybackCommandEvent["command"],
      device: string,
    ): number | null;
  };
}

/** What kind of paired device makes the call. */
export type Caller = "phone" | "pc";

export type CallResult =
  { status: 200; body: unknown } | { status: 400 | 404 | 500 | 503 };

interface RemoteChannel {
  input: ZodType;
  output: ZodType;
  /** Not bound to a workspace: no workspaceId is needed and none is opened. */
  global?: true;
  /** Also accepts ALL_ID and `collection:<id>`, run with no core over every
   *  shared workspace. */
  all?: true;
  /** Changes the library: for phones only, and never relayed to another PC. */
  write?: true;
  /** For phones only, like a write, though it changes nothing. */
  phoneOnly?: true;
  /** Drives this PC's playback: also phoneOnly, and 404 while the host's
   *  playbackControl setting is off. */
  control?: true;
  run(
    core: Core | null,
    workspaceId: string,
    input: never,
    deps: RemoteDeps,
    shared: readonly string[],
    /** The shared files of the collection; undefined for a workspace or ALL_ID. */
    refs: OrderedRef[] | undefined,
    /** The peers the caller may see: none for a paired PC. */
    peers: () => SharedPeer[],
    /** The calling device's name, as the settings list shows it. */
    device: string,
  ): unknown;
}

/** Whether the scope spans every shared workspace instead of one. */
const spansShared = (id: string) =>
  id === ALL_ID || collectionIdOf(id) !== null;

/** A folder path belongs to one workspace; across several (ALL_ID, a
 *  collection) it would match unrelated folders that happen to share the name. */
function scopedQuery<T extends { folder?: unknown }>(id: string, query: T): T {
  return spansShared(id) ? { ...query, folder: undefined } : query;
}

/** Every shared workspace, for ALL_ID. Only shared IDs are ever opened; one
 *  that fails to open is skipped, as on the desktop's All view. */
function sharedTargets(deps: RemoteDeps, shared: readonly string[]) {
  return queryTargets(
    shared.flatMap((sid) => {
      const c = deps.ws.byId(sid);
      return c ? [{ id: sid, core: c }] : [];
    }),
  );
}

/** The one bound workspace's target, or every shared one for ALL_ID or a
 *  collection. */
function scopeTargets(
  core: Core | null,
  id: string,
  deps: RemoteDeps,
  shared: readonly string[],
) {
  return spansShared(id)
    ? sharedTargets(deps, shared)
    : queryTargets(core ? [{ id, core }] : []);
}

/** A write named a file the workspace does not have (any more). */
class NoSuchFileError extends Error {}

/** The desktop cannot answer now: its renderer is loading or gone. */
class UnavailableError extends Error {}

/** Checked before every write, so that nothing is stored for a file ID that
 *  resolves to no file. */
function assertFile(core: Core, id: number): void {
  if (!q.fileDetail(core.db, id)) throw new NoSuchFileError();
}

const WatchLaterInput = ChannelInputs.collection_add_file.extend({
  collectionId: z.literal(WATCH_LATER_ID),
});

/** Plays on the phone itself. Where one got to comes with file_save_position. */
const RecordPlayInput = ChannelInputs.file_record_play
  .omit({ position: true })
  .extend({ via: z.literal("browser") });

/** Tells the window when the file was last opened, as just recorded. */
function tellAccessed(
  core: Core,
  workspaceId: string,
  id: number,
  deps: RemoteDeps,
): void {
  const at = q.fileDetail(core.db, id)?.lastAccessedAt;
  if (at != null)
    deps.edits.metaChanged({ workspaceId, id, lastAccessedAt: at });
}

/** The command as the renderer gets it: a play_file is checked against the
 *  shared workspaces and given its file's kind. Only this host's own shared
 *  files play; another PC's are not reachable this way. */
function checkedCommand(
  command: PlaybackCommand,
  deps: RemoteDeps,
  shared: readonly string[],
): RemotePlaybackCommandEvent["command"] {
  if (command.type !== "play_file") return command;
  const { workspaceId, fileId } = command.file;
  const core = shared.includes(workspaceId) ? deps.ws.byId(workspaceId) : null;
  const kind = core && q.fileDetail(core.db, fileId)?.kind;
  if (kind !== "video" && kind !== "audio") throw new NoSuchFileError();
  return { ...command, kind };
}

export const REMOTE_CHANNELS = {
  workspaces_list: {
    input: ChannelInputs.workspaces_list,
    output: z.object({
      workspaces: z.array(
        WorkspaceInfoSchema.omit({ path: true, active: true }),
      ),
      collections: z.array(UserCollectionSchema),
      peers: z.array(SharedPeerSchema),
    }),
    // A phone cannot know a workspace ID before it has listed them.
    global: true,
    run: (_core, _id, _input, deps, shared, _refs, peers) => ({
      workspaces: deps.ws
        .list()
        .filter((w) =>
          w.id === ALL_ID ? shared.length >= 2 : shared.includes(w.id),
        ),
      collections: sharedCollections(deps.collections(), shared),
      peers: peers(),
    }),
  },
  theme_get: {
    input: z.void(),
    output: RemoteThemesSchema.nullable(),
    // Colors only; a phone needs them before it has opened a workspace.
    global: true,
    run: (_core, _id, _input, deps) => deps.theme(),
  },
  // Apart from theme_get, so that a stylesheet the path scan refuses costs the
  // phone the part styles and not the colors.
  theme_css_get: {
    input: z.void(),
    output: RemoteCssSchema.nullable(),
    global: true,
    phoneOnly: true,
    run: (_core, _id, _input, deps) => deps.css(),
  },
  home_get: {
    input: z.void(),
    output: RemoteHomeSchema,
    global: true,
    phoneOnly: true,
    run: (_core, _id, _input, deps, shared) => {
      const home = deps.home();
      const show = home.show && shared.length > 0;
      // Their names can tell of any workspace: none without a Home to show.
      const used = new Set<string>(
        show ? home.layout?.map((m) => m.query) : undefined,
      );
      const roots = hostRoots(deps.ws);
      return {
        ...home,
        show,
        unreadable: home.unreadable.filter((id) => shared.includes(id)),
        collections: home.collections.filter(
          (c) =>
            used.has(`${SAVED_QUERY_PREFIX}${c.id}`) &&
            // A folder lies in one workspace, and Home draws on them all.
            !c.query.folder &&
            // The path scan would refuse the whole answer, and Home with it.
            !containsHostPath(c, roots),
        ),
      };
    },
  },
  logo_image: {
    input: z.void(),
    output: z.string().startsWith("data:image/png;base64,"),
    // Read on each call so a change of the pick shows up without a re-pair.
    global: true,
    run: (_core, _id, _input, deps) => deps.logo(),
  },
  files_search: {
    input: ChannelInputs.files_search,
    output: SearchResultSchema,
    all: true,
    run: (
      core: Core | null,
      id,
      input: z.infer<typeof ChannelInputs.files_search>,
      deps,
      shared,
      refs,
    ) =>
      deps.queryClient.run<SearchResult>({
        kind: "search",
        targets: scopeTargets(core, id, deps, shared),
        query: scopedQuery(id, input.query),
        refs,
      }),
  },
  files_random: {
    input: ChannelInputs.files_random,
    output: z.array(FileRowSchema).max(MAX_PAGE_SIZE),
    all: true,
    run: (
      core: Core | null,
      id,
      input: z.infer<typeof ChannelInputs.files_random>,
      deps,
      shared,
      refs,
    ) =>
      // input.shown names files by the client's workspace IDs: a phone's are
      // this host's, while a PC's own match none and drop out, as do a
      // phone's for another PC's files, which are relayed.
      deps.queryClient.run<FileRow[]>({
        kind: "random",
        targets: scopeTargets(core, id, deps, shared),
        query: scopedQuery(id, input.query ?? {}),
        refs,
        shown: input.shown?.filter((f) => shared.includes(f.workspaceId)),
        order: input.order,
      }),
  },
  tags_list_all: {
    input: ChannelInputs.tags_list_all,
    output: TagListSchema,
    all: true,
    // allWorkspaces is ignored: the scope is the bound workspace, or the
    // shared ones for ALL_ID and a collection (as the desktop's scopedCores).
    run: (core: Core | null, id, _input, deps, shared) =>
      deps.queryClient.run<TagList>({
        kind: "tagsList",
        targets: scopeTargets(core, id, deps, shared),
      }),
  },
  workspace_stats: {
    input: ChannelInputs.workspace_stats,
    output: WorkspaceStatsSchema,
    all: true,
    run: (core: Core | null, id, _input, deps, shared) =>
      deps.queryClient.run<WorkspaceStats>({
        kind: "stats",
        targets: scopeTargets(core, id, deps, shared),
      }),
  },
  graph_build: {
    input: ChannelInputs.graph_build,
    output: GraphPayloadSchema,
    all: true,
    run: (
      core: Core | null,
      id,
      input: z.infer<typeof ChannelInputs.graph_build>,
      deps,
      shared,
      refs,
    ) =>
      deps.queryClient.run<GraphPayload>({
        kind: "graph",
        targets: scopeTargets(core, id, deps, shared),
        query: scopedQuery(id, input.query),
        refs,
        maxFiles: input.maxFiles ?? GRAPH_MAX_FILES,
      }),
  },
  timeline_counts: {
    input: ChannelInputs.timeline_counts,
    output: TimelineCountsSchema,
    all: true,
    run: (
      core: Core | null,
      id,
      input: z.infer<typeof ChannelInputs.timeline_counts>,
      deps,
      shared,
      refs,
    ) =>
      deps.queryClient.run<TimelineCounts>({
        kind: "timeline",
        targets: scopeTargets(core, id, deps, shared),
        query: scopedQuery(id, input.query),
        refs,
        axis: input.axis,
      }),
  },
  activity_days: {
    input: ChannelInputs.activity_days,
    output: ActivityDaysSchema,
    all: true,
    run: (
      core: Core | null,
      id,
      input: z.infer<typeof ChannelInputs.activity_days>,
      deps,
      shared,
      refs,
    ) =>
      deps.queryClient.run<ActivityDays>({
        kind: "activity",
        targets: scopeTargets(core, id, deps, shared),
        query: scopedQuery(id, input.query),
        refs,
        metric: input.metric,
        from: input.from,
        to: input.to,
      }),
  },
  // The cursor carries the host's workspace ID under `ws`; it stays opaque to
  // the accessing side, which sends it back to the same host.
  history_list: {
    input: ChannelInputs.history_list,
    output: HistoryPageSchema,
    all: true,
    run: (
      core: Core | null,
      id,
      input: z.infer<typeof ChannelInputs.history_list>,
      deps,
      shared,
    ) =>
      deps.queryClient.run<HistoryPage>({
        kind: "history",
        targets: scopeTargets(core, id, deps, shared),
        query: input.query ?? {},
      }),
  },
  duplicates_list: {
    input: ChannelInputs.duplicates_list,
    output: DuplicatesResultSchema,
    all: true,
    run: (core: Core | null, id, _input, deps, shared) =>
      deps.queryClient.run<DuplicatesResult>({
        kind: "duplicates",
        targets: scopeTargets(core, id, deps, shared),
      }),
  },
  // As on the desktop: a workspace being scanned is left out (its files not
  // yet reached read as missing) and `scanning` says so.
  missing_files_list: {
    input: ChannelInputs.missing_files_list,
    output: MissingFilesResultSchema,
    all: true,
    run: async (core: Core | null, id, _input, deps, shared) => {
      const all = scopeTargets(core, id, deps, shared);
      const idle = all.filter((t) => !deps.isScanning(t.id));
      const result = await deps.queryClient.run<
        Omit<MissingFilesResult, "scanning">
      >({ kind: "missing", targets: idle, limit: MAX_BULK_FILES });
      return { ...result, scanning: idle.length < all.length };
    },
  },
  file_photo_details: {
    input: ChannelInputs.file_photo_details,
    output: PhotoDetailsResultSchema.nullable(),
    run: (
      core: Core,
      _id,
      input: z.infer<typeof ChannelInputs.file_photo_details>,
    ) => photoDetailsOf(core, input.id),
  },
  file_subtitles: {
    input: ChannelInputs.file_subtitles,
    output: z.array(SubtitleCueSchema),
    run: (
      core: Core,
      _id,
      input: z.infer<typeof ChannelInputs.file_subtitles>,
    ) => subtitleCues(core, input.id, input.track, input.windowStart),
  },
  file_get: {
    input: ChannelInputs.file_get,
    output: FileDetailSchema.omit({ absPath: true }).nullable(),
    // No recordAccess: a paired PC reads this too, and it is no write. A phone
    // sends file_record_open.
    // The query layer leaves workspaceId to the IPC layer; the output schema needs it.
    run: (core: Core, id, input: z.infer<typeof ChannelInputs.file_get>) => {
      const file = q.fileDetail(core.db, input.id);
      return file && { ...scrubMeta(file), workspaceId: id };
    },
  },
  // The writes. They answer null, since a call's answer is JSON.
  file_set_favorite: {
    input: ChannelInputs.file_set_favorite,
    output: z.null(),
    write: true,
    run: (
      core: Core,
      workspaceId,
      { id, favorite }: z.infer<typeof ChannelInputs.file_set_favorite>,
      deps,
    ) => {
      assertFile(core, id);
      q.setFavorite(core.db, id, favorite);
      deps.edits.metaChanged({ workspaceId, id, favorite: favorite ? 1 : 0 });
      return null;
    },
  },
  file_set_rating: {
    input: ChannelInputs.file_set_rating.extend({
      rating: z.number().int().min(0).max(5),
    }),
    output: z.null(),
    write: true,
    run: (
      core: Core,
      workspaceId,
      { id, rating }: z.infer<typeof ChannelInputs.file_set_rating>,
      deps,
    ) => {
      assertFile(core, id);
      q.setRating(core.db, id, rating);
      deps.edits.metaChanged({ workspaceId, id, rating });
      return null;
    },
  },
  collection_add_file: {
    input: WatchLaterInput,
    output: z.null(),
    write: true,
    run: (
      core: Core,
      workspaceId,
      { id }: z.infer<typeof WatchLaterInput>,
      deps,
    ) => {
      assertFile(core, id);
      deps.edits.setWatchLater(workspaceId, id, true);
      return null;
    },
  },
  collection_remove_file: {
    input: WatchLaterInput,
    output: z.null(),
    write: true,
    run: (
      core: Core,
      workspaceId,
      { id }: z.infer<typeof WatchLaterInput>,
      deps,
    ) => {
      assertFile(core, id);
      deps.edits.setWatchLater(workspaceId, id, false);
      return null;
    },
  },
  // What was opened and played on the phone counts as on the desktop (#1156).
  file_record_open: {
    input: ChannelInputs.file_get,
    output: z.null(),
    write: true,
    run: (
      core: Core,
      workspaceId,
      { id }: z.infer<typeof ChannelInputs.file_get>,
      deps,
    ) => {
      assertFile(core, id);
      q.recordAccess(core.db, id);
      tellAccessed(core, workspaceId, id, deps);
      return null;
    },
  },
  file_record_play: {
    input: RecordPlayInput,
    output: z.null(),
    write: true,
    run: (
      core: Core,
      workspaceId,
      { id, via }: z.infer<typeof RecordPlayInput>,
      deps,
    ) => {
      assertFile(core, id);
      q.recordPlay(core.db, id, via, null);
      deps.edits.played(workspaceId, id);
      tellAccessed(core, workspaceId, id, deps);
      return null;
    },
  },
  file_save_position: {
    input: ChannelInputs.file_save_position,
    output: z.null(),
    write: true,
    run: (
      core: Core,
      workspaceId,
      {
        id,
        position,
        duration,
        ended,
        urgent,
      }: z.infer<typeof ChannelInputs.file_save_position>,
      deps,
    ) => {
      assertFile(core, id);
      deps.positions.queue(
        `${workspaceId}:${id}`,
        () => {
          // Looked up now: a held write can outlive the workspace.
          const db = deps.ws.byId(workspaceId)?.db;
          if (!db) return;
          q.savePlayPosition(db, id, { position, duration, ended });
          // While it plays on, the window's progress bars need not creep along.
          const file = urgent && q.fileDetail(db, id);
          if (!file) return;
          const { resumePosition, progress } = file;
          deps.edits.metaChanged({ workspaceId, id, resumePosition, progress });
        },
        urgent,
      );
      return null;
    },
  },
  // What a phone shows about the PC itself: its name, and whether it may
  // control its playback (so that it offers to only where it may).
  host_get: {
    input: z.void(),
    output: z.object({
      name: z.string().max(255),
      playbackControl: z.boolean(),
    }),
    global: true,
    phoneOnly: true,
    run: (_core, _id, _input, deps) => ({
      name: deps.hostName().slice(0, 255),
      playbackControl: deps.playback.allowed(),
    }),
  },
  // The phone asks again every second while its remote is open; nothing here
  // reads a workspace DB.
  playback_get: {
    input: z.void(),
    output: PlaybackStateSchema,
    global: true,
    phoneOnly: true,
    control: true,
    run: (_core, _id, _input, deps, shared) => {
      const state = deps.playback.state(shared);
      if (!state) throw new UnavailableError();
      return state;
    },
  },
  playback_command: {
    input: PlaybackCommandSchema,
    // The seq it was sent at (RemotePlayback.command).
    output: z.number().int(),
    global: true,
    phoneOnly: true,
    control: true,
    run: (
      _core,
      _id,
      input: PlaybackCommand,
      deps,
      shared,
      _refs,
      _peers,
      device,
    ) => {
      const seq = deps.playback.command(
        checkedCommand(input, deps, shared),
        device,
      );
      if (seq === null) throw new UnavailableError();
      return seq;
    },
  },
} satisfies Record<string, RemoteChannel>;

type RemoteName = keyof typeof REMOTE_CHANNELS;

/** ffprobe's `format.filename` is the absolute host path; copy without it. */
function scrubMeta<T extends { meta: unknown }>(file: T): T {
  const meta = file.meta;
  if (!isRecord(meta) || !isRecord(meta.format) || !("filename" in meta.format))
    return file;
  const format = { ...meta.format };
  delete format.filename;
  return { ...file, meta: { ...meta, format } };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const slashes = (s: string) => s.replaceAll("\\", "/");

/** True when any string (or key) in `value` contains one of the host roots. */
export function containsHostPath(
  value: unknown,
  roots: readonly string[],
): boolean {
  // Fail closed: an occurrence is a leak unless the character before it continues
  // a relative path segment ("project/data/clip.mp4" for a root of "/data").
  // Anything else before it (start, "/", ":", "|", quotes, ...) is a boundary.
  const segment = "\\p{L}\\p{N}._~-";
  const needles = roots
    .map((r) => slashes(r).replace(/\/+$/, ""))
    .filter((r) => r !== "")
    .map(
      (r) =>
        new RegExp(`(?<![${segment}])${escapeRegExp(r)}(?![${segment}])`, "u"),
    );
  const walk = (v: unknown): boolean => {
    if (typeof v === "string") {
      const s = slashes(v);
      return needles.some((n) => n.test(s));
    }
    if (Array.isArray(v)) return v.some(walk);
    if (isRecord(v))
      return Object.entries(v).some(([k, x]) => walk(k) || walk(x));
    return false;
  };
  return walk(value);
}

function hostRoots(ws: RemoteDeps["ws"]): string[] {
  const roots: string[] = [];
  for (const w of ws.list()) {
    if (w.path) roots.push(w.path);
    // Not ws.byId(): that would open (and migrate) every registered workspace.
    if (w.path) roots.push(Core.resolveRoot(w.path));
  }
  return roots;
}

function isChannel(name: string): name is RemoteName {
  return Object.hasOwn(REMOTE_CHANNELS, name);
}

export async function callRemote(
  deps: RemoteDeps,
  channel: string,
  body: unknown,
  shared: readonly string[],
  caller: Caller,
  /** The calling device's name, for the desktop to say who controls it. */
  device = "",
): Promise<CallResult> {
  if (!isRecord(body)) return { status: 400 };
  if (!isChannel(channel)) return { status: 404 };
  const entry: RemoteChannel = REMOTE_CHANNELS[channel];
  if ((entry.write || entry.phoneOnly || entry.control) && caller !== "phone")
    return { status: 404 };
  // Read on every call, never cached: turning it off must show at once.
  if (entry.control && !deps.playback.allowed()) return { status: 404 };
  // Read on every call, never cached: an unshare must show at once.
  const peers = () => (caller === "phone" ? deps.peers.shared() : []);
  let workspaceId = "";
  let core: Core | null = null;
  let refs: OrderedRef[] | undefined;
  let relay = false;
  if (!entry.global) {
    if (typeof body.workspaceId !== "string") return { status: 400 };
    workspaceId = body.workspaceId;
    const collectionId = collectionIdOf(workspaceId);
    const remote = parseRemoteWorkspaceId(workspaceId);
    if (remote) {
      if (entry.write) return { status: 404 };
      // A PC's All and collections, as the host's own, only on `all` channels.
      const spans =
        remote.hostId === ALL_ID || collectionIdOf(remote.hostId) !== null;
      if ((spans && !entry.all) || !peerTargetShared(peers(), workspaceId))
        return { status: 404 };
      relay = true;
    } else if (workspaceId === ALL_ID) {
      if (!entry.all || shared.length < 2) return { status: 404 };
    } else if (collectionId !== null) {
      // Resolved on every call, never cached: an unshare must show at once.
      const found = entry.all
        ? collectionRefs(deps.collections(), collectionId, shared)
        : null;
      if (!found) return { status: 404 };
      refs = found;
    } else {
      core = shared.includes(workspaceId) ? deps.ws.byId(workspaceId) : null;
      if (!core) return { status: 404 };
    }
  }

  const parsed = entry.input.safeParse(body.input);
  if (!parsed.success) return { status: 400 };
  const input: unknown = parsed.data;
  if (
    isRecord(input) &&
    "workspaceId" in input &&
    input.workspaceId !== workspaceId
  )
    return { status: 404 };

  let raw: unknown;
  if (relay) {
    try {
      // Only the global channels are not app channels, and they never relay.
      raw = await deps.peers.forward(
        channel as ChannelName,
        workspaceId,
        input,
      );
    } catch (e) {
      // The PC is offline, refused, or answered what the router rejects; the
      // phone refetches the list to show the PC's status.
      log.warn(`remote: ${channel} relay failed`, e);
      return { status: 503 };
    }
  }
  try {
    if (!relay)
      raw = await entry.run(
        core,
        workspaceId,
        input as never,
        deps,
        shared,
        refs,
        peers,
        device,
      );
    const out = entry.output.parse(raw);
    if (containsHostPath(out, hostRoots(deps.ws))) {
      log.error(`remote: host path in response to ${channel}`);
      return { status: 500 };
    }
    return { status: 200, body: out };
  } catch (e) {
    if (e instanceof NoSuchFileError) return { status: 404 };
    if (e instanceof UnavailableError) return { status: 503 };
    log.error(`remote: ${channel} failed`);
    return { status: 500 };
  }
}

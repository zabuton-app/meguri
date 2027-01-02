// Typed IPC wrapper. Uses window.api exposed by the Electron preload.
//
// Channel signatures (input + output types) come from shared/ipc/channels.ts,
// which is also what main validates against — so the renderer wrapper and the
// main handler cannot drift apart.
import type { CommandJob, CommandsState } from "@shared/commands";
import type { ExclusionPattern } from "@shared/scanExclusions";
import type {
  AboutInfo,
  ChannelInput,
  ChannelName,
  ChannelOutput,
  CssThemesState,
  CustomCssChanged,
  CustomCssState,
  WindowState,
} from "@shared/ipc/channels";
import type { PreloadInvokeChannel } from "@shared/ipc/channelNames";
import type {
  HomeLayout,
  LibraryMergeEvent,
  LogoId,
  ScanDone,
  ScanProgress,
  TagRef,
  FileMetaChanged,
  ThumbDone,
  RemotePlaybackCommandEvent,
  UpdateInfo,
} from "@shared/ipc/schema";
import type { GraphDims } from "@shared/ipc/graph";
import type {
  AutoTagAssignment,
  AutoTagConfig,
  AutoTagEditTarget,
} from "@shared/autoTag";

export interface Bridge {
  invoke<T = unknown>(channel: string, args?: unknown): Promise<T>;
  on(channel: string, cb: (payload: unknown) => void): () => void;
  addDroppedWorkspace(file: File): Promise<unknown>;
}

// Fallback for when the preload hasn't loaded (prevents a blank screen and surfaces the cause).
const fallback: Bridge = {
  invoke: <T>() =>
    Promise.reject<T>(
      new Error(
        "IPC bridge (window.api) is not initialized. The preload script failed to load.",
      ),
    ),
  on: () => () => {},
  addDroppedWorkspace: () =>
    Promise.reject(
      new Error(
        "IPC bridge (window.api) is not initialized. The preload script failed to load.",
      ),
    ),
};

const bridge: Bridge = (window as unknown as { api?: Bridge }).api ?? fallback;

// Channel-name-aware invoke. Args are required when ChannelInput<C> is non-void.
// Preload-only channels are excluded: the preload refuses them from here.
function invoke<C extends Exclude<ChannelName, PreloadInvokeChannel>>(
  channel: C,
  ...args: ChannelInput<C> extends void ? [] : [ChannelInput<C>]
): Promise<ChannelOutput<C>> {
  return bridge.invoke<ChannelOutput<C>>(channel, args[0]);
}

export const api = {
  appStatus: () => invoke("app_status"),
  libraryMergeRetry: () => invoke("library_merge_retry"),
  /** App + runtime versions for the Settings "About" section. */
  aboutInfo: () => invoke("about_info"),
  workspaceStats: () => invoke("workspace_stats"),
  workspacesList: () => invoke("workspaces_list"),
  workspaceAdd: () => invoke("workspace_add"),
  /** Register a folder dropped from the OS; the preload resolves its path. */
  workspaceAddDropped: (file: File) =>
    bridge.addDroppedWorkspace(file) as Promise<
      ChannelOutput<"workspace_add_path">
    >,
  workspaceRemove: (id: string) => invoke("workspace_remove", { id }),
  workspaceSwitch: (id: string) => invoke("workspace_switch", { id }),
  workspaceReorder: (ids: string[]) => invoke("workspace_reorder", { ids }),
  workspaceSetEmoji: (id: string, emoji: string | null) =>
    invoke("workspace_set_emoji", { id, emoji }),
  collectionCreate: (name: string, emoji?: string) =>
    invoke("collection_create", { name, emoji }),
  collectionRemove: (id: string) => invoke("collection_remove", { id }),
  collectionReorder: (ids: string[]) => invoke("collection_reorder", { ids }),
  /** Order of the files inside one collection — the "manual" sort. */
  collectionReorderItems: (
    collectionId: string,
    items: { workspaceId: string; fileId: number }[],
  ) => invoke("collection_reorder_items", { collectionId, items }),
  collectionSetEmoji: (id: string, emoji: string | null) =>
    invoke("collection_set_emoji", { id, emoji }),
  collectionRename: (id: string, name: string) =>
    invoke("collection_rename", { id, name }),
  collectionAddFile: (collectionId: string, id: number, workspaceId: string) =>
    invoke("collection_add_file", { collectionId, id, workspaceId }),
  collectionRemoveFile: (
    collectionId: string,
    id: number,
    workspaceId: string,
  ) => invoke("collection_remove_file", { collectionId, id, workspaceId }),
  /** Add or remove a whole selection's membership in one write. */
  collectionSetMembership: (
    collectionId: string,
    targets: ChannelInput<"collection_set_membership">["targets"],
    op: ChannelInput<"collection_set_membership">["op"],
  ) => invoke("collection_set_membership", { collectionId, targets, op }),
  smartCollectionsList: () => invoke("smart_collections_list"),
  smartCollectionsImport: (
    collections: ChannelInput<"smart_collections_import">["collections"],
    defaultId: string | null,
  ) => invoke("smart_collections_import", { collections, defaultId }),
  smartCollectionAdd: (
    collection: ChannelInput<"smart_collection_add">["collection"],
  ) => invoke("smart_collection_add", { collection }),
  smartCollectionRemove: (id: string) =>
    invoke("smart_collection_remove", { id }),
  smartCollectionSetDefault: (id: string | null) =>
    invoke("smart_collection_set_default", { id }),
  scanStart: (includeExcluded?: boolean, rebuild?: boolean) =>
    invoke("scan_start", { includeExcluded, rebuild }),
  scanCancel: (wsId?: string) => invoke("scan_cancel", { wsId }),
  scanUnreadableWorkspaces: () => invoke("scan_unreadable_workspaces"),
  filesSearch: (query: ChannelInput<"files_search">["query"]) =>
    invoke("files_search", { query }),
  filesRandom: (
    query?: ChannelInput<"files_random">["query"],
    shown?: ChannelInput<"files_random">["shown"],
    order?: ChannelInput<"files_random">["order"],
  ) => invoke("files_random", { query, shown, order }),
  /** Child folders of one folder in a workspace (folder view). */
  foldersList: (workspaceId: string, path: string) =>
    invoke("folders_list", { workspaceId, path }),
  /** Selected folders expanded into their files, for a bulk edit. */
  folderFiles: (workspaceId: string, paths: string[]) =>
    invoke("folder_files", { workspaceId, paths }),
  /** The whole graph of the active target for a query (graph view). */
  graphBuild: (
    query: ChannelInput<"graph_build">["query"],
    maxFiles?: number,
  ) => invoke("graph_build", { query, maxFiles }),
  /** Per-day file counts of the active target for a query (contribution graph). */
  activityDays: (input: ChannelInput<"activity_days">) =>
    invoke("activity_days", input),
  timelineCounts: (input: ChannelInput<"timeline_counts">) =>
    invoke("timeline_counts", input),
  graphLayoutGet: (scope: string, dims: GraphDims = 2) =>
    invoke("graph_layout_get", { scope, dims }),
  graphLayoutSet: (
    scope: string,
    keys: string[],
    xy: number[],
    dims: GraphDims = 2,
  ) => invoke("graph_layout_set", { scope, keys, xy, dims }),
  fileGet: (id: number, workspaceId: string) =>
    invoke("file_get", { id, workspaceId }),
  fileDownloadOrigin: (id: number, workspaceId: string) =>
    invoke("file_download_origin", { id, workspaceId }),
  filePhotoDetails: (id: number, workspaceId: string) =>
    invoke("file_photo_details", { id, workspaceId }),
  fileSubtitles: (
    id: number,
    workspaceId: string,
    track: number,
    windowStart: number,
  ) => invoke("file_subtitles", { id, workspaceId, track, windowStart }),
  fileSetRating: (id: number, workspaceId: string, rating: number) =>
    invoke("file_set_rating", { id, workspaceId, rating }),
  fileSetFavorite: (id: number, workspaceId: string, favorite: boolean) =>
    invoke("file_set_favorite", { id, workspaceId, favorite }),
  fileSetNote: (id: number, workspaceId: string, note: string | null) =>
    invoke("file_set_note", { id, workspaceId, note }),
  fileDeleteFromIndex: (id: number, workspaceId: string) =>
    invoke("file_delete_from_index", { id, workspaceId }),
  fileAddTag: (id: number, workspaceId: string, name: string) =>
    invoke("file_add_tag", { id, workspaceId, name }),
  fileRemoveTag: (id: number, workspaceId: string, tagId: number) =>
    invoke("file_remove_tag", { id, workspaceId, tagId }),
  /** One tag edit over a whole selection, grouped by workspace (see files_bulk_tag). */
  filesBulkTag: (
    targets: ChannelInput<"files_bulk_tag">["targets"],
    add: string[],
    remove: string[],
  ) => invoke("files_bulk_tag", { targets, add, remove }),
  /** Favorite / rating over a whole selection. Omitted fields are left alone. */
  filesBulkMeta: (
    targets: ChannelInput<"files_bulk_meta">["targets"],
    patch: { favorite?: boolean; rating?: number },
  ) => invoke("files_bulk_meta", { targets, ...patch }),
  /** The targets' rows as they now stand; one that is gone is left out. */
  filesByIds: (targets: ChannelInput<"files_by_ids">["targets"]) =>
    invoke("files_by_ids", { targets }),
  tagsList: (workspaceId: string, prefix: string, limit?: number) =>
    invoke("tags_list", { workspaceId, prefix, limit }),
  /**
   * Whole tag catalog for the tag management screen (scope follows the active
   * view), or of every workspace when asked.
   */
  tagsListAll: (opts?: { allWorkspaces: boolean }) =>
    invoke("tags_list_all", opts),
  /** The extensions of every workspace's files, most first (#731). */
  extListAll: () => invoke("ext_list_all"),
  tagRename: (from: TagRef, to: string) => invoke("tag_rename", { from, to }),
  tagMerge: (from: TagRef[], into: TagRef) =>
    invoke("tag_merge", { from, into }),
  tagDelete: (tags: TagRef[]) => invoke("tag_delete", { tags }),
  fileRecordPlay: (
    id: number,
    workspaceId: string,
    via: ChannelInput<"file_record_play">["via"],
    position?: number,
  ) => invoke("file_record_play", { id, workspaceId, via, position }),
  /** Where playback of a file stands; see PositionWriter (main) and usePlaybackPosition. */
  fileSavePosition: (
    id: number,
    workspaceId: string,
    report: Omit<ChannelInput<"file_save_position">, "id" | "workspaceId">,
  ) => invoke("file_save_position", { id, workspaceId, ...report }),
  /** Cross-file play-history timeline (scoped to the active workspace, or all for All/collections). */
  historyList: (query?: ChannelInput<"history_list">["query"]) =>
    invoke("history_list", { query }),
  historyClear: () => invoke("history_clear"),
  /** Duplicate groups by (content_hash, size) — same scope rule as historyList. */
  duplicatesList: () => invoke("duplicates_list"),
  /** Files a scan no longer found on disk — same scope rule as historyList. */
  missingFilesList: () => invoke("missing_files_list"),
  missingFilesPurge: (
    targets: ChannelInput<"missing_files_purge">["targets"],
  ) => invoke("missing_files_purge", { targets }),
  bookmarkAdd: (id: number, workspaceId: string, sec: number) =>
    invoke("bookmark_add", { id, workspaceId, sec }),
  bookmarkRemove: (id: number, workspaceId: string, bookmarkId: number) =>
    invoke("bookmark_remove", { id, workspaceId, bookmarkId }),
  /** Regenerate the main thumbnail from the given video offset; pass null to revert to auto. */
  thumbSetOffset: (id: number, workspaceId: string, sec: number | null) =>
    invoke("thumb_set_offset", { id, workspaceId, sec }),
  /** Export the frame at `sec` as a still image via a native save dialog. */
  frameExport: (id: number, workspaceId: string, sec: number) =>
    invoke("frame_export", { id, workspaceId, sec }),
  openExternal: (id: number, workspaceId: string) =>
    invoke("open_external", { id, workspaceId }),
  openFolder: (id: number, workspaceId: string) =>
    invoke("open_folder", { id, workspaceId }),
  dragFiles: (targets: ChannelInput<"drag_files">) =>
    invoke("drag_files", targets),
  /** Queue a command on files; resolves with the jobs it queued. */
  commandRun: (input: ChannelInput<"command_run">) =>
    invoke("command_run", input),
  commandCancel: (jobId: string) => invoke("command_cancel", { jobId }),
  commandJobs: () => invoke("command_jobs"),
  commandsList: () => invoke("commands_list"),
  /** Show the file a finished job wrote in the OS file manager. */
  commandJobReveal: (jobId: string) => invoke("command_job_reveal", { jobId }),
  /** What a run would write, for the user to confirm first. */
  commandPreview: (input: ChannelInput<"command_preview">) =>
    invoke("command_preview", input),
  commandsFileOpen: () => invoke("commands_file_open"),
  commandsFileReveal: () => invoke("commands_file_reveal"),
  /** Copies a built-in command into commands.json under `name`. */
  commandCopyBuiltin: (commandId: string, name: string) =>
    invoke("command_copy_builtin", { commandId, name }),
  /** Open a folder of the folder view in the OS file manager. */
  folderOpenInFileManager: (workspaceId: string, path: string) =>
    invoke("folder_open_in_file_manager", { workspaceId, path }),
  /** Copy a folder of the folder view's absolute path to the clipboard. */
  folderCopyPath: (workspaceId: string, path: string) =>
    invoke("folder_copy_path", { workspaceId, path }),
  copyFilePath: (id: number, workspaceId: string) =>
    invoke("copy_file_path", { id, workspaceId }),
  openUrl: (url: string) => invoke("open_url", { url }),
  openDevTools: () => invoke("open_devtools"),
  /** Close the main window (hides to tray when tray support is enabled). */
  windowClose: () => invoke("window_close"),
  windowMinimize: () => invoke("window_minimize"),
  windowToggleMaximize: () => invoke("window_toggle_maximize"),
  windowState: () => invoke("window_state"),
  /** A double click on the title bar (macOS: main applies the system setting). */
  windowTitleBarDoubleClick: () => invoke("window_title_bar_double_click"),
  /** Place macOS's traffic lights at (x, y) in the window (macOS only). */
  windowSetButtonPosition: (x: number, y: number) =>
    invoke("window_set_button_position", { x, y }),
  /** Show or hide macOS's traffic lights (macOS only). */
  windowSetButtonVisibility: (visible: boolean) =>
    invoke("window_set_button_visibility", visible),
  /** Check GitHub for a newer release. `force` bypasses the throttle. null = check failed. */
  updateCheck: (force?: boolean) => invoke("update_check", { force }),
  updateGetSettings: () => invoke("update_get_settings"),
  updateSetAutoCheck: (enabled: boolean) =>
    invoke("update_set_auto_check", { enabled }),
  updateIgnore: (version: string) => invoke("update_ignore", { version }),
  crashReportsList: () => invoke("crash_reports_list"),
  /** Delete a crash report and the crash dumps of its run. */
  crashReportDelete: (id: string) => invoke("crash_report_delete", { id }),
  /** Open the folder the crash dumps are kept in. */
  crashReportsOpenFolder: () => invoke("crash_reports_open_folder"),
  /** Auto-tagging (rules, dictionary, applying), configured app-wide. */
  autoTagGet: () => invoke("auto_tag_get"),
  autoTagSet: (config: AutoTagConfig) => invoke("auto_tag_set", { config }),
  autoTagFiles: () => invoke("auto_tag_files"),
  autoTagApply: (assignments: AutoTagAssignment[], keep?: string[]) =>
    invoke("auto_tag_apply", { assignments, keep }),
  /**
   * files_bulk_tag for the screen: only files still where it read them, and a
   * removal takes every spelling of the tag.
   */
  autoTagEdit: (
    targets: AutoTagEditTarget[],
    add: string[],
    remove: string[],
  ) => invoke("auto_tag_edit", { targets, add, remove }),
  autoTagUndo: (undoIds: string[]) => invoke("auto_tag_undo", { undoIds }),
  autoTagReapply: () => invoke("auto_tag_reapply"),
  /** App logo variant (window + tray icon), persisted in main's settings. */
  logoGet: () => invoke("logo_get"),
  logoSet: (logo: LogoId) => invoke("logo_set", { logo }),
  /** The in-app logo of each variant, as a data URL. */
  logoImages: () => invoke("logo_images"),
  homeSettingsGet: () => invoke("home_settings_get"),
  /** Change one or both; resolves to what was stored. */
  homeSettingsSet: (patch: ChannelInput<"home_settings_set">) =>
    invoke("home_settings_set", patch),
  /** Home's modules; null for the default ones. */
  homeLayoutGet: () => invoke("home_layout_get"),
  homeLayoutSet: (layout: HomeLayout | null) =>
    invoke("home_layout_set", layout),
  /** The Markdown a new note starts from, "" for none (#345). */
  noteTemplateGet: () => invoke("note_template_get"),
  /** Store the note template; resolves to what was stored. */
  noteTemplateSet: (template: string) =>
    invoke("note_template_set", { template }),
  /** User stylesheet (<userData>/custom.css); the switch is persisted in main's settings. */
  customCssGet: () => invoke("custom_css_get"),
  customCssSetEnabled: (enabled: boolean) =>
    invoke("custom_css_set_enabled", { enabled }),
  customCssOpen: () => invoke("custom_css_open"),
  remoteAccessGet: () => invoke("remote_access_get"),
  remoteAccessSet: (patch: ChannelInput<"remote_access_set">) =>
    invoke("remote_access_set", patch),
  remoteTailscaleCheck: () => invoke("remote_tailscale_check"),
  remotePairingStart: () => invoke("remote_pairing_start"),
  remotePeerCodeStart: () => invoke("remote_peer_code_start"),
  remoteOpenCodes: () => invoke("remote_open_codes"),
  remoteDeviceRevoke: (id: string) => invoke("remote_device_revoke", { id }),
  remoteThemeReport: (theme: ChannelInput<"remote_theme_report">) =>
    invoke("remote_theme_report", theme),
  remoteResumeReport: (enabled: boolean) =>
    invoke("remote_resume_report", enabled),
  remotePlaybackReport: (report: ChannelInput<"remote_playback_report">) =>
    invoke("remote_playback_report", report),
  /** Other PCs this one connects to; no token or address reaches the renderer. */
  peersGet: () => invoke("peers_get"),
  peersSetEnabled: (enabled: boolean) =>
    invoke("peers_set_enabled", { enabled }),
  peerCodeInspect: (code: string) => invoke("peer_code_inspect", { code }),
  peerAdd: (input: ChannelInput<"peer_add">) => invoke("peer_add", input),
  peerRename: (id: string, name: string) => invoke("peer_rename", { id, name }),
  peerRemove: (id: string) => invoke("peer_remove", { id }),
  peerCheck: (id: string) => invoke("peer_check", { id }),
  peerFileDownload: (input: ChannelInput<"peer_file_download">) =>
    invoke("peer_file_download", input),
  peerSetCollapsed: (id: string, collapsed: boolean) =>
    invoke("peer_set_collapsed", { id, collapsed }),
  /** Scan exclusions (#282); saving hides what the patterns cover at once. */
  scanExclusionsGet: () => invoke("scan_exclusions_get"),
  scanExclusionsSetPatterns: (patterns: ExclusionPattern[]) =>
    invoke("scan_exclusions_set_patterns", { patterns }),
  scanExclusionsFolders: (workspaceId: string) =>
    invoke("scan_exclusions_folders", { workspaceId }),
  scanExclusionsAddFolder: (workspaceId: string, path: string) =>
    invoke("scan_exclusions_add_folder", { workspaceId, path }),
  scanExclusionsUpdateFolders: (
    workspaceId: string,
    change: { add: string[]; remove: string[] },
  ) => invoke("scan_exclusions_update_folders", { workspaceId, ...change }),
  scanExclusionsPickFolder: (workspaceId: string) =>
    invoke("scan_exclusions_pick_folder", { workspaceId }),
  scanExclusionsPreview: (pattern: ExclusionPattern) =>
    invoke("scan_exclusions_preview", { pattern }),
  /** CSS theme files in <userData>/themes; the pick is persisted in main's settings. */
  cssThemesGet: () => invoke("css_themes_get"),
  cssThemeSelect: (file: string | null) => invoke("css_theme_select", { file }),
  cssThemesOpenFolder: () => invoke("css_themes_open_folder"),
  petsList: () => invoke("pets_list"),
  petsOpenFolder: () => invoke("pets_open_folder"),
};

export {
  ALL_ID,
  COLLECTION_ID_PREFIX,
  collectionTarget,
} from "@shared/workspaceIds";

// --- Events ---
// Re-exported for compatibility with components that imported these from this module.
export type {
  AboutInfo,
  CssThemesState,
  CustomCssState,
  LogoId,
  ScanDone,
  ScanProgress,
  ThumbDone,
  UpdateInfo,
};

// bridge.on subscribes synchronously, so the unlisten function is returned
// directly: an effect can hand it straight back as its cleanup.
type Unlisten = () => void;
export const events = {
  onScanProgress: (cb: (p: ScanProgress) => void): Unlisten =>
    bridge.on("scan:progress", (p) => cb(p as ScanProgress)),
  onThumbDone: (cb: (event: ThumbDone) => void): Unlisten =>
    bridge.on("thumb:done", (p) => cb(p as ThumbDone)),
  onFileMetaChanged: (cb: (change: FileMetaChanged) => void): Unlisten =>
    bridge.on("file:meta-changed", (p) => cb(p as FileMetaChanged)),
  onScanDone: (cb: (d: ScanDone) => void): Unlisten =>
    bridge.on("scan:done", (p) => cb(p as ScanDone)),
  onWorkspaceChanged: (cb: (activeId: string | null) => void): Unlisten =>
    bridge.on("workspace:changed", (p) =>
      cb((p as { activeId: string | null }).activeId),
    ),
  onUpdateAvailable: (cb: (info: UpdateInfo) => void): Unlisten =>
    bridge.on("update:available", (p) => cb(p as UpdateInfo)),
  /** The tray asks to open Settings on a tab. */
  onSettingsOpen: (cb: (tab: string) => void): Unlisten =>
    bridge.on("settings:open", (p) => cb((p as { tab: string }).tab)),
  onLibraryMerge: (cb: (e: LibraryMergeEvent) => void): Unlisten =>
    bridge.on("library:merge", (p) => cb(p as LibraryMergeEvent)),
  onCssThemesChanged: (cb: (s: CssThemesState) => void): Unlisten =>
    bridge.on("css-themes:changed", (p) => cb(p as CssThemesState)),
  onCustomCssChanged: (cb: (e: CustomCssChanged) => void): Unlisten =>
    bridge.on("custom-css:changed", (p) => cb(p as CustomCssChanged)),
  onWindowState: (cb: (s: WindowState) => void): Unlisten =>
    bridge.on("window:state", (p) => cb(p as WindowState)),
  /** The jobs that changed, together: one event for a whole request. */
  onCommandJobs: (cb: (jobs: CommandJob[]) => void): Unlisten =>
    bridge.on("command:jobs", (p) => cb(p as CommandJob[])),
  onCommandsChanged: (cb: (state: CommandsState) => void): Unlisten =>
    bridge.on("commands:changed", (p) => cb(p as CommandsState)),
  /** A paired phone asks this PC's playback to do something (#851). */
  onRemotePlaybackCommand: (
    cb: (e: RemotePlaybackCommandEvent) => void,
  ): Unlisten =>
    bridge.on("remote:playback-command", (p) =>
      cb(p as RemotePlaybackCommandEvent),
    ),
  /** The stored peers or their status changed; ask peersGet() again. */
  onPeersChanged: (cb: () => void): Unlisten =>
    bridge.on("peers:changed", () => cb()),
};

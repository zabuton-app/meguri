// Where a call goes while a workspace of another PC is in play: forwarded to
// that PC's host, answered with "nothing" here, or refused. The renderer calls
// the same channels as for a local workspace; handle() asks this first and
// runs the local handler only when it answers null, so a local call never
// waits on a peer.
import type { PeerRecord } from "../core/appConfig.js";
import type { PeerRouter } from "../core/ipcHandler.js";
import { VIDEO_DECODE_MAX_PARALLEL } from "../core/mediaConcurrency.js";
import type { Workspaces } from "../core/workspaces.js";
import { REMOTE_CHANNELS } from "../remote/channels.js";
import type {
  ChannelInput,
  ChannelName,
  ChannelOutput,
} from "../../shared/ipc/channels.js";
import {
  ALL_ID,
  collectionIdOf,
  parseRemoteWorkspaceId,
  remoteWorkspaceId,
} from "../../shared/workspaceIds.js";
import { PeerError, type PeerFailure } from "./client.js";
import type { PeerMonitor } from "./monitor.js";

type HostChannel = keyof typeof REMOTE_CHANNELS;

/**
 * - forward: sent to the host; `active` targets the active remote workspace,
 *   `input` the input's own workspaceId
 * - empty: what the view already shows for "nothing", without a call
 * - local: always the local handler (global channels, and ones that touch
 *   local workspaces by their own IDs)
 * - refuse: a remote target throws; anything else runs locally
 */
type Route<C extends ChannelName> =
  | (C extends HostChannel
      ? { forward: true; scope: "active" | "input" }
      : never)
  | { empty: (input: ChannelInput<C>) => ChannelOutput<C> }
  | "local"
  | "refuse";

const nothing = () => undefined;

// Every channel, so a new one fails typecheck until it is classified. A
// reader without a host channel is emptied, a writer refused.
export const PEER_ROUTES: { [C in ChannelName]: Route<C> } = {
  // Answered by the router itself while a remote workspace is active.
  app_status: "local",
  library_merge_retry: "local",
  about_info: "local",
  workspace_stats: { forward: true, scope: "active" },
  workspaces_list: "local",
  workspace_add: "local",
  workspace_add_path: "local",
  workspace_remove: "local",
  workspace_reorder: "local",
  workspace_switch: "local",
  workspace_set_emoji: "local",
  collection_create: "local",
  collection_remove: "local",
  collection_reorder: "local",
  collection_reorder_items: "refuse",
  collection_set_emoji: "local",
  collection_rename: "local",
  collection_add_file: "refuse",
  collection_remove_file: "refuse",
  collection_set_membership: "refuse",
  smart_collections_list: "local",
  smart_collections_import: "local",
  smart_collection_add: "local",
  smart_collection_remove: "local",
  smart_collection_set_default: "local",
  scan_start: { empty: () => "" },
  scan_cancel: "local",
  scan_unreadable_workspaces: { empty: () => [] },
  files_search: { forward: true, scope: "active" },
  files_random: { forward: true, scope: "active" },
  folders_list: { empty: ({ path }) => ({ path, folders: [], fileCount: 0 }) },
  folder_files: {
    empty: ({ paths }) => paths.map((p) => ({ path: p, total: 0, rows: [] })),
  },
  graph_build: { forward: true, scope: "active" },
  graph_layout_get: { empty: () => null },
  graph_layout_set: "refuse",
  activity_days: { forward: true, scope: "active" },
  timeline_counts: { forward: true, scope: "active" },
  file_get: { forward: true, scope: "input" },
  file_download_origin: { empty: () => [] },
  file_photo_details: { forward: true, scope: "input" },
  file_subtitles: { forward: true, scope: "input" },
  file_set_rating: "refuse",
  file_set_favorite: "refuse",
  file_set_note: "refuse",
  file_delete_from_index: "refuse",
  // The player calls these as it does locally; no play history is kept for a
  // remote file on either side.
  file_record_play: { empty: nothing },
  file_save_position: { empty: nothing },
  history_list: { forward: true, scope: "active" },
  duplicates_list: { forward: true, scope: "active" },
  missing_files_list: { forward: true, scope: "active" },
  missing_files_purge: "refuse",
  history_clear: "refuse",
  file_add_tag: "refuse",
  files_bulk_tag: "refuse",
  files_bulk_meta: "refuse",
  files_by_ids: { empty: () => [] },
  file_remove_tag: "refuse",
  tags_list: { empty: () => [] },
  tags_list_all: { forward: true, scope: "active" },
  ext_list_all: { empty: () => ({ extensions: [] }) },
  tag_rename: "refuse",
  tag_merge: "refuse",
  tag_delete: "refuse",
  // The auto-tagging screen works on every local workspace, whichever is
  // active; only edits naming a remote one are refused.
  auto_tag_get: "local",
  auto_tag_set: "local",
  auto_tag_files: "local",
  auto_tag_apply: "refuse",
  auto_tag_edit: "refuse",
  auto_tag_undo: "local",
  auto_tag_reapply: "local",
  bookmark_add: "refuse",
  bookmark_remove: "refuse",
  thumb_set_offset: "refuse",
  frame_export: "refuse",
  open_external: "refuse",
  open_folder: "refuse",
  drag_files: "refuse",
  folder_open_in_file_manager: "refuse",
  folder_copy_path: "refuse",
  copy_file_path: "refuse",
  open_url: "local",
  open_devtools: "local",
  window_close: "local",
  window_minimize: "local",
  window_toggle_maximize: "local",
  window_state: "local",
  window_title_bar_double_click: "local",
  window_set_button_position: "local",
  window_set_button_visibility: "local",
  update_check: "local",
  update_get_settings: "local",
  update_set_auto_check: "local",
  update_ignore: "local",
  crash_reports_list: "local",
  crash_report_delete: "local",
  crash_reports_open_folder: "local",
  logo_get: "local",
  logo_set: "local",
  logo_images: "local",
  home_settings_get: "local",
  home_settings_set: "local",
  home_layout_get: "local",
  home_layout_set: "local",
  note_template_get: "local",
  note_template_set: "local",
  scan_exclusions_get: "local",
  scan_exclusions_set_patterns: "local",
  scan_exclusions_folders: { empty: () => ({ folders: [] }) },
  scan_exclusions_add_folder: "refuse",
  scan_exclusions_update_folders: "refuse",
  scan_exclusions_pick_folder: "refuse",
  scan_exclusions_preview: "local",
  custom_css_get: "local",
  custom_css_set_enabled: "local",
  custom_css_open: "local",
  remote_access_get: "local",
  remote_access_set: "local",
  remote_tailscale_check: "local",
  remote_pairing_start: "local",
  remote_peer_code_start: "local",
  remote_open_codes: "local",
  remote_device_revoke: "local",
  remote_theme_report: "local",
  remote_resume_report: "local",
  remote_playback_report: "local",
  peers_get: "local",
  peers_set_enabled: "local",
  peer_code_inspect: "local",
  peer_add: "local",
  peer_rename: "local",
  peer_remove: "local",
  peer_check: "local",
  peer_set_collapsed: "local",
  peer_file_download: "local",
  css_themes_get: "local",
  css_theme_select: "local",
  css_themes_open_folder: "local",
  pets_list: "local",
  pets_open_folder: "local",
  command_run: "refuse",
  command_cancel: "local",
  command_jobs: "local",
  commands_list: "local",
  command_job_reveal: "local",
  command_preview: "refuse",
  commands_file_open: "local",
  commands_file_reveal: "local",
  command_copy_builtin: "local",
};

const REFUSED = "Not available on a remote workspace";

const FAILURE_TEXT: Record<PeerFailure, string> = {
  offline: "is offline",
  not_found: "no longer shares this workspace",
  bad_response: "sent an answer Meguri cannot read",
  unauthorized: "no longer accepts this PC",
  cert_changed: "has a different certificate than when it was paired",
  host_old: "runs an older Meguri",
  client_old: "runs a newer Meguri",
  timeout: "took too long to answer",
};

type Target = { peerId: string; hostId: string };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** The workspace IDs an input names: `workspaceId` (bulk targets included) and a graph `scope`. */
function workspaceIdsIn(v: unknown, out: string[] = []): string[] {
  if (Array.isArray(v)) for (const x of v) workspaceIdsIn(x, out);
  else if (isRecord(v))
    for (const [k, x] of Object.entries(v)) {
      if ((k === "workspaceId" || k === "scope") && typeof x === "string")
        out.push(x);
      else workspaceIdsIn(x, out);
    }
  return out;
}

/** The first remote workspace `ids` name, or null. */
function firstRemote(ids: string[]): Target | null {
  for (const id of ids) {
    const remote = parseRemoteWorkspaceId(id);
    if (remote) return remote;
  }
  return null;
}

/** Every `workspaceId`, and each of a `workspaceIds` list or a graph's
 *  `workspaces` table (an array of strings; objects under that key are not
 *  IDs), through `map`. */
export function mapWorkspaceIds(
  v: unknown,
  map: (id: string) => string,
): unknown {
  if (Array.isArray(v)) return v.map((x) => mapWorkspaceIds(x, map));
  if (!isRecord(v)) return v;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === "workspaceId" && typeof x === "string") out[k] = map(x);
    else if (
      (k === "workspaceIds" || k === "workspaces") &&
      Array.isArray(x) &&
      x.every((id) => typeof id === "string")
    )
      out[k] = x.map(map);
    else out[k] = mapWorkspaceIds(x, map);
  }
  return out;
}

/** The router, plus forwarding to a named workspace for a phone's relayed call. */
export interface PeerRelayRouter extends PeerRouter {
  /** Sends `channel` to the peer `remoteId` names; rejects unless the channel
   *  is a forwarded one and the peer is stored. */
  forwardTo(
    channel: ChannelName,
    remoteId: string,
    input: unknown,
  ): Promise<unknown>;
}

export function createPeerRouter(o: {
  ws: Pick<Workspaces, "activeRemote">;
  monitor: PeerMonitor;
  peers: () => PeerRecord[];
  mediaBase: () => string | null;
  isDevMode: () => boolean;
  /** An answer named a workspace the stored list lacks: the host added one
   *  since the last check, so the list wants refreshing. */
  onForeignWorkspace?: (peerId: string) => void;
}): PeerRelayRouter {
  const peerOf = (peerId: string) =>
    o.peers().find((p) => p.id === peerId) ?? null;

  const target = (route: Route<ChannelName>, input: unknown): Target | null => {
    if (route === "local") return null;
    if (typeof route === "object" && "forward" in route) {
      return route.scope === "active"
        ? o.ws.activeRemote()
        : firstRemote(workspaceIdsIn(input));
    }
    // A call that names workspaces is about those; one that names none is
    // about the active view.
    const ids = workspaceIdsIn(input);
    return ids.length > 0 ? firstRemote(ids) : o.ws.activeRemote();
  };

  const appStatus = (t: Target): ChannelOutput<"app_status"> | null => {
    const peer = peerOf(t.peerId);
    if (!peer) return null;
    const collectionId = collectionIdOf(t.hostId);
    const collection =
      collectionId === null
        ? undefined
        : peer.collections.find((c) => c.id === collectionId);
    const workspace =
      t.hostId === ALL_ID
        ? "All"
        : collectionId !== null
          ? (collection?.name ?? t.hostId)
          : (peer.workspaces.find((w) => w.id === t.hostId)?.name ?? t.hostId);
    return {
      root: workspace,
      ready: true,
      initError: null,
      initErrorKind: null,
      mediaBase: o.mediaBase(),
      workspaceId: remoteWorkspaceId(t.peerId, t.hostId),
      devMode: o.isDevMode(),
      decodeSlots: VIDEO_DECODE_MAX_PARALLEL,
      remote: {
        peerId: t.peerId,
        host: peer.name,
        workspace,
        status: o.monitor.status(t.peerId),
        shared:
          collectionId !== null
            ? collection !== undefined
            : t.hostId === ALL_ID
              ? peer.workspaces.length >= 2
              : peer.workspaces.some((w) => w.id === t.hostId),
      },
    };
  };

  const forward = async (
    channel: HostChannel,
    t: Target,
    input: unknown,
  ): Promise<unknown> => {
    const peer = peerOf(t.peerId);
    if (!peer) throw new Error(REFUSED);
    const client = o.monitor.client(t.peerId);
    if (!client) throw new Error(`${peer.name} is not connected`);
    const known = new Set([t.hostId, ...peer.workspaces.map((w) => w.id)]);
    try {
      const raw = await client.call(
        channel,
        t.hostId,
        // The host checks an input's workspaceId against the one it is bound to.
        isRecord(input) && "workspaceId" in input
          ? { ...input, workspaceId: t.hostId }
          : input,
      );
      const schema = REMOTE_CHANNELS[channel].output;
      // validate() stops at the first problem, where a parse would record one
      // for every wrong element of a long list; the parse then only strips.
      if (!schema.validate(raw)) throw new PeerError("bad_response");
      return mapWorkspaceIds(schema.parse(raw), (id) => {
        if (!known.has(id)) {
          o.onForeignWorkspace?.(t.peerId);
          throw new PeerError("bad_response");
        }
        return remoteWorkspaceId(t.peerId, id);
      });
    } catch (e) {
      const failure = e instanceof PeerError ? e.failure : "bad_response";
      // The monitor decides whether this says anything about the peer itself.
      o.monitor.report(t.peerId, failure);
      throw new Error(`${peer.name} ${FAILURE_TEXT[failure]}`, { cause: e });
    }
  };

  return {
    route(channel, input) {
      if (channel === "app_status") {
        const active = o.ws.activeRemote();
        const status = active && appStatus(active);
        return status ? Promise.resolve({ value: status }) : null;
      }
      const route = PEER_ROUTES[channel] as Route<ChannelName>;
      const t = target(route, input);
      if (!t) return null;
      if (route === "refuse") return Promise.reject(new Error(REFUSED));
      if (typeof route === "object" && "empty" in route)
        return Promise.resolve({ value: route.empty(input as never) });
      return forward(channel as HostChannel, t, input).then((value) => ({
        value,
      }));
    },
    // Not through target(): a phone names its workspace, while `scope: "active"`
    // would follow whatever the desktop has open.
    forwardTo(channel, remoteId, input) {
      const route = PEER_ROUTES[channel] as Route<ChannelName>;
      const t = parseRemoteWorkspaceId(remoteId);
      if (typeof route !== "object" || !("forward" in route) || !t)
        return Promise.reject(new Error(REFUSED));
      return forward(channel as HostChannel, t, input);
    },
  };
}

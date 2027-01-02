import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_MEDIA_SEC } from "../../../shared/resume.js";
import { PositionWriter } from "../../core/positionWriter.js";
import { REMOTE_THEME_TOKENS } from "../../../shared/remoteTheme.js";
import {
  ALL_ID,
  HOME_ID,
  WATCH_LATER_ID,
  collectionTarget,
  remoteWorkspaceId,
} from "../../../shared/workspaceIds.js";
import { sharedPeers } from "../peerShare.js";
import { sharedIds } from "../shared.js";
import type {
  RemoteTheme,
  RemoteThemes,
  RemoteCss,
  HomeModule,
  RemoteHome,
  SmartCollection,
  SearchQuery,
  SearchResult,
  SharedPeer,
} from "../../../shared/ipc/schema.js";
import { searchWorkspaces } from "../../core/crossWorkspace.js";
import { MANUAL_SORT } from "../../../shared/sortDir.js";
import type { Core } from "../../core/index.js";
import { openDb, type DB } from "../../core/db.js";
import { fileDetail, upsertScanRoot } from "../../core/queries.js";
import { QueryExecutor, type QueryRequest } from "../../core/queryExec.js";
import { insertFile, newDb } from "../../core/__tests__/helpers.js";
import {
  type Caller,
  type CallResult,
  callRemote,
  containsHostPath,
  REMOTE_CHANNELS,
  type RemoteDeps,
} from "../channels.js";
import type { PeerView } from "../../../shared/ipc/schema.js";

vi.mock("../../core/logger.js", () => ({
  scopedLog: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }),
  default: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

const ROOT = "/fake/root";
let fx: ReturnType<typeof setup>;
let themeReport: RemoteThemes | null = null;
let cssReport: RemoteCss | null = null;
let home: RemoteHome;
let playbackAllowed = false;
const playbackState = vi.fn<RemoteDeps["playback"]["state"]>();
const playbackCommand = vi.fn<RemoteDeps["playback"]["command"]>();

function setup() {
  const { db, rootId } = newDb();
  const run = vi.fn(async () => ({ items: [], nextCursor: null }));
  const cores: Record<string, Core> = {
    a: { db, root: ROOT, dbPath: ":memory:", libraryPath: ":memory:" } as Core,
    b: { db, root: "/other/root" } as Core,
  };
  const deps: RemoteDeps = {
    ws: {
      byId: (id) => cores[id] ?? null,
      list: () => [
        { id: ALL_ID, path: "", label: "All", active: false },
        { id: "a", path: ROOT, label: "A", active: true },
        { id: "b", path: "/other/root", label: "B", active: false },
      ],
    },
    queryClient: { run } as unknown as RemoteDeps["queryClient"],
    theme: () => themeReport,
    css: () => cssReport,
    home: () => home,
    logo: () => logoUrl,
    isScanning: (id) => scanning.has(id),
    peers: { shared: () => peerList, forward: peerForward },
    edits: { setWatchLater: vi.fn(), played: vi.fn(), metaChanged: vi.fn() },
    positions: new PositionWriter(() => {}),
    hostName: () => "LIVING-PC",
    playback: {
      allowed: () => playbackAllowed,
      state: playbackState,
      command: playbackCommand,
    },
    collections: () => [
      {
        id: "c1",
        name: "Mix",
        items: [
          { workspaceId: "a", fileId: 1, addedAt: 5, position: 0 },
          { workspaceId: "b", fileId: 2, addedAt: 6, position: 1 },
        ],
        createdAt: 1,
        updatedAt: 2,
      },
    ],
  };
  return { db, rootId, run, deps };
}

beforeEach(() => {
  themeReport = null;
  cssReport = null;
  home = {
    show: true,
    startOnHome: false,
    resumePlayback: true,
    unreadable: [],
    layout: null,
    collections: [],
  };
  playbackAllowed = false;
  playbackState.mockReset().mockReturnValue(null);
  playbackCommand.mockReset().mockReturnValue(1);
  scanning.clear();
  logoUrl = "data:image/png;base64,AAA";
  fx = setup();
  shared = ["a"];
  peerList = [];
  peerForward.mockReset();
});

const emptyGraph = {
  workspaces: ["a"],
  files: {
    ws: [0],
    id: [1],
    metaKey: ["m"],
    relPath: ["x.mp4"],
    kind: ["video"],
    duration: [null],
    hasThumb: [true],
    plays: [0],
  },
  tags: { namespace: [], name: [] },
  edgeSets: [],
  totalFiles: 1,
  truncated: false,
};
const scanning = new Set<string>();
let logoUrl = "data:image/png;base64,AAA";
let shared: readonly string[] = ["a"];
let peerList: SharedPeer[] = [];
const peerForward = vi.fn<RemoteDeps["peers"]["forward"]>();
const call = (channel: string, body: unknown) =>
  callRemote(fx.deps, channel, body, shared, "phone");

describe("callRemote", () => {
  it("theme_get needs no workspaceId and returns the host's theme", async () => {
    expect(await call("theme_get", {})).toEqual({
      status: 200,
      body: null,
    });
    const vars = Object.fromEntries(
      REMOTE_THEME_TOKENS.map((t) => [t, "rgb(1, 2, 3)"]),
    ) as RemoteTheme["vars"];
    themeReport = {
      light: { appearance: "light", vars },
      dark: { appearance: "dark", vars },
    };
    expect(await call("theme_get", {})).toEqual({
      status: 200,
      body: themeReport,
    });
  });

  it("home_get returns Home's settings, to a phone only", async () => {
    home = {
      show: true,
      startOnHome: true,
      resumePlayback: false,
      // Of these only "a" is shared.
      unreadable: ["a", "b"],
      layout: null,
      collections: [],
    };
    expect(await call("home_get", {})).toEqual({
      status: 200,
      body: {
        show: true,
        startOnHome: true,
        resumePlayback: false,
        unreadable: ["a"],
        layout: null,
        collections: [],
      },
    });
    expect(await callRemote(fx.deps, "home_get", {}, shared, "pc")).toEqual({
      status: 404,
    });
  });

  describe("home_get's layout", () => {
    const module = (query: HomeModule["query"], y: number): HomeModule => ({
      id: query,
      query,
      view: "grid",
      x: 0,
      y,
      w: 4,
      h: 1,
    });
    const saved = (
      id: string,
      name: string,
      query: SmartCollection["query"],
    ): SmartCollection => ({ id, name, query, createdAt: 1, updatedAt: 1 });
    const answer = async () => {
      const r = await call("home_get", {});
      expect(r.status).toBe(200);
      return (r as { body: RemoteHome }).body;
    };

    it("comes with the smart collections it uses, and no others", async () => {
      home.layout = [module("saved:x", 0), module("favorites", 1)];
      home.collections = [
        saved("x", "Trips", { q: "sea" }),
        saved("y", "Other", { q: "hill" }),
      ];
      expect(await answer()).toMatchObject({
        layout: home.layout,
        collections: [{ id: "x", name: "Trips", query: { q: "sea" } }],
      });
      expect(Object.keys((await answer()).collections[0]).sort()).toEqual([
        "id",
        "name",
        "query",
      ]);
    });

    it("leaves out a smart collection limited to a folder", async () => {
      home.layout = [module("saved:x", 0)];
      home.collections = [
        saved("x", "Trips", { folder: { path: "trips", recursive: true } }),
      ];
      const { layout, collections } = await answer();
      expect(layout).toEqual(home.layout);
      expect(collections).toEqual([]);
    });

    it.each([
      ["name", saved("x", `in ${ROOT}`, { q: "sea" })],
      ["conditions", saved("x", "Trips", { q: `${ROOT}/sea` })],
      // Of a workspace that is not shared.
      ["name, unshared", saved("x", "/other/root", { q: "sea" })],
    ])("leaves out only one with a host path: %s", async (_, leaky) => {
      home.layout = [module("saved:x", 0), module("saved:z", 1)];
      home.collections = [leaky, saved("z", "Hills", { q: "hill" })];
      expect((await answer()).collections.map((c) => c.id)).toEqual(["z"]);
    });

    it("names no smart collection while no Home is shown", async () => {
      home.layout = [module("saved:x", 0)];
      home.collections = [saved("x", "Trips", { q: "sea" })];
      home.show = false;
      expect((await answer()).collections).toEqual([]);
      home.show = true;
      shared = [];
      expect((await answer()).collections).toEqual([]);
    });

    it("is null while it was never changed", async () => {
      home.collections = [saved("x", "Trips", { q: "sea" })];
      expect(await answer()).toMatchObject({ layout: null, collections: [] });
    });
  });

  it("home_get shows no Home while nothing is shared", async () => {
    shared = [];
    expect(await call("home_get", {})).toMatchObject({
      body: { show: false },
    });
  });

  it("theme_css_get returns the stylesheets, to a phone only", async () => {
    cssReport = { appearance: null, theme: "a{}", custom: "" };
    expect(await call("theme_css_get", {})).toEqual({
      status: 200,
      body: cssReport,
    });
    expect(
      await callRemote(fx.deps, "theme_css_get", {}, shared, "pc"),
    ).toEqual({ status: 404 });
  });

  it("logo_image returns the picked logo with no workspace", async () => {
    expect(await call("logo_image", {})).toEqual({
      status: 200,
      body: "data:image/png;base64,AAA",
    });
  });

  it("logo_image fails closed when the logo is not a PNG data URL", async () => {
    logoUrl = "/home/user/logo.png";
    expect(await call("logo_image", {})).toEqual({ status: 500 });
  });

  it("logo_image takes no input", async () => {
    expect(await call("logo_image", { input: { x: 1 } })).toEqual({
      status: 400,
    });
  });

  it("logo_image follows a change of pick", async () => {
    await call("logo_image", {});
    logoUrl = "data:image/png;base64,BBB";
    expect(await call("logo_image", {})).toEqual({
      status: 200,
      body: "data:image/png;base64,BBB",
    });
  });

  it("an unknown channel is 404", async () => {
    for (const ch of ["workspace_remove", "open_folder", "__proto__"])
      expect(await call(ch, { workspaceId: "a" })).toEqual({ status: 404 });
  });

  it("exposes exactly these channels", () => {
    expect(Object.keys(REMOTE_CHANNELS).sort()).toEqual([
      "activity_days",
      "collection_add_file",
      "collection_remove_file",
      "duplicates_list",
      "file_get",
      "file_photo_details",
      "file_record_open",
      "file_record_play",
      "file_save_position",
      "file_set_favorite",
      "file_set_rating",
      "file_subtitles",
      "files_random",
      "files_search",
      "graph_build",
      "history_list",
      "home_get",
      "host_get",
      "logo_image",
      "missing_files_list",
      "playback_command",
      "playback_get",
      "tags_list_all",
      "theme_css_get",
      "theme_get",
      "timeline_counts",
      "workspace_stats",
      "workspaces_list",
    ]);
  });

  it("a malformed body is 400", async () => {
    expect(await call("file_get", null)).toEqual({ status: 400 });
    expect(await call("file_get", { workspaceId: 1 })).toEqual({ status: 400 });
  });

  it("a workspace that is not shared is 404 like one that does not exist", async () => {
    const input = { id: 1, workspaceId: "b" };
    expect(await call("file_get", { workspaceId: "b", input })).toEqual({
      status: 404,
    });
    expect(await call("file_get", { workspaceId: "zzz", input })).toEqual({
      status: 404,
    });
  });

  it("an input naming another workspace is 404", async () => {
    expect(
      await call("file_get", {
        workspaceId: "a",
        input: { id: 1, workspaceId: "b" },
      }),
    ).toEqual({ status: 404 });
  });

  it("a bad input is 400 with no body", async () => {
    const r = await call("file_get", {
      workspaceId: "a",
      input: { id: "x", workspaceId: "a" },
    });
    expect(r).toEqual({ status: 400 });
  });

  it("workspaces_list lists only shared workspaces, without paths", async () => {
    const r = await call("workspaces_list", { workspaceId: "a" });
    expect(r).toEqual({
      status: 200,
      body: {
        workspaces: [{ id: "a", label: "A" }],
        collections: [
          {
            id: "c1",
            name: "Mix",
            active: false,
            locked: false,
            items: [{ workspaceId: "a", fileId: 1, addedAt: 5 }],
            createdAt: 1,
            // The host's updatedAt is not sent: it moves for unshared items too.
            updatedAt: 1,
          },
        ],
        peers: [],
      },
    });
  });

  it("files_search targets only the named workspace", async () => {
    const query = { q: "cat", favorite: true };
    const r = await call("files_search", {
      workspaceId: "a",
      input: { query },
    });
    expect(r.status).toBe(200);
    const arg = fx.run.mock.calls[0] as unknown as [
      { targets: { id: string }[]; query: unknown },
    ];
    expect(arg[0].targets).toHaveLength(1);
    expect(arg[0].targets[0]?.id).toBe("a");
    expect(arg[0].query).toMatchObject(query);
  });

  it("file_get does not record access", async () => {
    const id = insertFile(fx.db, fx.rootId, { relPath: "x.mp4" });
    const r = await call("file_get", {
      workspaceId: "a",
      input: { id, workspaceId: "a" },
    });
    expect(r.status).toBe(200);
    const row = fx.db
      .prepare("SELECT last_accessed_at AS t FROM file_meta")
      .all() as { t: number | null }[];
    expect(row.every((x) => x.t === null)).toBe(true);
  });

  it("file_get drops absPath and meta.format.filename", async () => {
    const id = insertFile(fx.db, fx.rootId, { relPath: "x.mp4" });
    fx.db.prepare("UPDATE files SET meta = ? WHERE id = ?").run(
      JSON.stringify({
        format: { filename: `${ROOT}/x.mp4`, duration: "1.0" },
      }),
      id,
    );
    const r = await call("file_get", {
      workspaceId: "a",
      input: { id, workspaceId: "a" },
    });
    expect(r.status).toBe(200);
    const body = (r as { body: Record<string, unknown> }).body;
    expect(body).not.toHaveProperty("absPath");
    expect(body.meta).toEqual({ format: { duration: "1.0" } });
    for (const k of ["note", "tags", "playHistory", "exif"])
      expect(body).toHaveProperty(k);
  });

  it("a host path anywhere in the result fails closed", async () => {
    const id = insertFile(fx.db, fx.rootId, { relPath: "x.mp4" });
    fx.db
      .prepare("UPDATE files SET meta = ? WHERE id = ?")
      .run(JSON.stringify({ format: { tags: { comment: ROOT } } }), id);
    const r = await call("file_get", {
      workspaceId: "a",
      input: { id, workspaceId: "a" },
    });
    expect(r).toEqual({ status: 500 });
  });

  it("opens only the target workspace", async () => {
    const byId = vi.spyOn(fx.deps.ws, "byId");
    await call("file_get", { workspaceId: "a", input: { id: 1 } });
    expect(byId).toHaveBeenCalledTimes(1);
    expect(byId).toHaveBeenCalledWith("a");
  });

  it("workspaces_list needs no workspaceId and opens nothing", async () => {
    const byId = vi.spyOn(fx.deps.ws, "byId");
    const r = await call("workspaces_list", {});
    expect(r).toMatchObject({
      status: 200,
      body: { workspaces: [{ id: "a", label: "A" }] },
    });
    // A workspaceId, if sent, is ignored.
    await call("workspaces_list", { workspaceId: "nope" });
    expect(byId).not.toHaveBeenCalled();
  });

  it("uses the shared IDs it is given", async () => {
    shared = ["b"];
    expect(
      await call("file_get", { workspaceId: "a", input: { id: 1 } }),
    ).toEqual({ status: 404 });
    const r = await call("workspaces_list", {});
    expect(r).toMatchObject({
      status: 200,
      body: {
        workspaces: [{ id: "b", label: "B" }],
        collections: [
          { id: "c1", items: [{ workspaceId: "b", fileId: 2, addedAt: 6 }] },
        ],
      },
    });
  });
});

describe("callRemote for other PCs", () => {
  const P = "3f2b8c1e-9a4d-4e6f-8b1a-2c3d4e5f6a7b";
  const COL = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
  const W1 = remoteWorkspaceId(P, "ab12");
  const W2 = remoteWorkspaceId(P, "cd34");
  const PC_ALL = remoteWorkspaceId(P, ALL_ID);
  const PC_COL = remoteWorkspaceId(P, collectionTarget(COL));
  const view: PeerView = {
    id: P,
    name: "study-pc",
    status: "online",
    lastConnectedAt: 1,
    collapsed: false,
    allId: PC_ALL,
    workspaces: [
      { id: W1, name: "Movies" },
      { id: W2, name: "Music" },
    ],
    collections: [{ id: PC_COL, name: "Fav", locked: false, count: 1 }],
  };
  const share = (ids: string[], shareAll = false) => {
    peerList = sharedPeers({ shareAll, sharedWorkspaceIds: ids }, [view], true);
  };
  const callAs = (
    caller: "phone" | "pc",
    channel: string,
    workspaceId: string,
    input: unknown,
  ) => callRemote(fx.deps, channel, { workspaceId, input }, shared, caller);
  const peersOf = (r: CallResult) =>
    (r as { body: { peers: unknown[] } }).body.peers;

  it("a PC caller sees no peers and reaches none", async () => {
    share([], true);
    const r = await callRemote(fx.deps, "workspaces_list", {}, shared, "pc");
    expect(r.status).toBe(200);
    expect(peersOf(r)).toEqual([]);
    expect(
      await callAs("pc", "file_get", W1, { id: 1, workspaceId: W1 }),
    ).toEqual({ status: 404 });
    expect(await callAs("pc", "files_search", W1, { query: {} })).toEqual({
      status: 404,
    });
    expect(peerForward).not.toHaveBeenCalled();
  });

  it("a phone lists the shared peers without desktop-only fields", async () => {
    share([], true);
    const r = await call("workspaces_list", {});
    expect(peersOf(r)).toEqual([
      {
        id: P,
        name: "study-pc",
        status: "online",
        allId: PC_ALL,
        workspaces: view.workspaces,
        collections: view.collections,
      },
    ]);
  });

  it("a partial selection offers that workspace only", async () => {
    share([W1]);
    const r = await call("workspaces_list", {});
    expect(peersOf(r)).toEqual([
      expect.objectContaining({
        allId: null,
        workspaces: [{ id: W1, name: "Movies" }],
        collections: [],
      }),
    ]);
    for (const id of [PC_ALL, PC_COL, W2])
      expect(await callAs("phone", "files_search", id, { query: {} })).toEqual({
        status: 404,
      });
    expect(peerForward).not.toHaveBeenCalled();
    peerForward.mockResolvedValueOnce({ items: [], nextCursor: null });
    expect(await callAs("phone", "files_search", W1, { query: {} })).toEqual({
      status: 200,
      body: { items: [], nextCursor: null },
    });
  });

  it("under share all, a PC's All and collection reach the relay", async () => {
    share([], true);
    for (const id of [PC_ALL, PC_COL]) {
      peerForward.mockResolvedValueOnce({ items: [], nextCursor: null });
      expect(await callAs("phone", "files_search", id, { query: {} })).toEqual({
        status: 200,
        body: { items: [], nextCursor: null },
      });
      expect(peerForward).toHaveBeenLastCalledWith("files_search", id, {
        query: {},
      });
    }
  });

  it("relays a call on a shared peer workspace and returns its answer", async () => {
    share([], true);
    const answer = {
      tags: [
        {
          namespace: "",
          name: "x",
          qualified: "x",
          fileCount: 1,
          bySource: [],
          pipelineOwned: false,
          workspaceIds: [W2],
        },
      ],
      truncated: false,
    };
    peerForward.mockResolvedValueOnce(answer);
    const r = await callAs("phone", "tags_list_all", W2, undefined);
    expect(peerForward).toHaveBeenCalledWith("tags_list_all", W2, undefined);
    expect(r).toEqual({ status: 200, body: answer });

    peerForward.mockResolvedValueOnce(null);
    const input = { id: 7, workspaceId: PC_COL };
    expect(await callAs("phone", "file_get", W1, input)).toEqual({
      status: 404,
    });
    peerForward.mockResolvedValueOnce(null);
    expect(
      await callAs("phone", "file_get", W1, { id: 7, workspaceId: W1 }),
    ).toEqual({ status: 200, body: null });
    expect(peerForward).toHaveBeenLastCalledWith("file_get", W1, {
      id: 7,
      workspaceId: W1,
    });
  });

  it("checks the input before relaying", async () => {
    share([], true);
    expect(
      await callAs("phone", "file_get", W1, { id: "x", workspaceId: W1 }),
    ).toEqual({ status: 400 });
    // A PC's All and collections are not one workspace, as on the host.
    expect(
      await callAs("phone", "file_get", PC_ALL, { id: 1, workspaceId: PC_ALL }),
    ).toEqual({ status: 404 });
    expect(peerForward).not.toHaveBeenCalled();
  });

  it("a refused or failed relay is 503, a bad or leaking answer 500", async () => {
    share([], true);
    // The router rejects an answer naming a workspace the record lacks.
    peerForward.mockRejectedValueOnce(new Error("study-pc sent an answer"));
    expect(await callAs("phone", "files_search", W1, { query: {} })).toEqual({
      status: 503,
    });
    peerForward.mockResolvedValueOnce({ nonsense: true });
    expect(await callAs("phone", "files_search", W1, { query: {} })).toEqual({
      status: 500,
    });
    const tags = (name: string) => ({
      tags: [
        {
          namespace: "",
          name,
          qualified: "x",
          fileCount: 1,
          bySource: [],
          pipelineOwned: false,
          workspaceIds: [W1],
        },
      ],
      truncated: false,
    });
    peerForward.mockResolvedValueOnce(tags(`${ROOT}/x`));
    expect(await callAs("phone", "tags_list_all", W1, undefined)).toEqual({
      status: 500,
    });
    // The same answer without the host root passes.
    peerForward.mockResolvedValueOnce(tags("x"));
    expect((await callAs("phone", "tags_list_all", W1, undefined)).status).toBe(
      200,
    );
  });

  it("follows the share set on every call", async () => {
    share([], true);
    peerForward.mockResolvedValue({ items: [], nextCursor: null });
    expect(
      (await callAs("phone", "files_search", W1, { query: {} })).status,
    ).toBe(200);
    peerList = [];
    expect(await callAs("phone", "files_search", W1, { query: {} })).toEqual({
      status: 404,
    });
  });

  it("host All still needs two host workspaces with peers shared", async () => {
    share([], true);
    const r = await call("workspaces_list", {});
    const ids = (r as { body: { workspaces: { id: string }[] } }).body
      .workspaces;
    expect(ids.map((w) => w.id)).toEqual(["a"]);
    expect(
      await callAs("phone", "files_search", ALL_ID, { query: {} }),
    ).toEqual({ status: 404 });
  });
});

describe("the playback channels", () => {
  const state = {
    seq: 3,
    file: { workspaceId: "a", fileId: 1, kind: "video" as const },
    title: "clip.mp4",
    playing: true,
    position: 12,
    at: 1000,
    rate: 1,
    duration: 60,
    canSeek: true,
    hasPrevious: false,
    hasNext: false,
    volume: 0.5,
    muted: false,
    hidden: false,
  };
  const control = (
    channel: string,
    input: unknown,
    caller: Caller = "phone",
  ): Promise<CallResult> =>
    callRemote(fx.deps, channel, { input }, shared, caller, "Pixel");
  beforeEach(() => {
    playbackAllowed = true;
  });

  it("are 404 while the host does not allow them, and to a paired PC", async () => {
    playbackState.mockReturnValue(state);
    playbackAllowed = false;
    expect(await control("playback_get", undefined)).toEqual({ status: 404 });
    expect(await control("playback_command", { type: "pause" })).toEqual({
      status: 404,
    });
    playbackAllowed = true;
    expect(await control("playback_get", undefined, "pc")).toEqual({
      status: 404,
    });
    expect(await control("playback_command", { type: "pause" }, "pc")).toEqual({
      status: 404,
    });
    expect(playbackCommand).not.toHaveBeenCalled();
  });

  it("host_get names the PC and says whether it may be controlled, to a phone only", async () => {
    expect(await control("host_get", undefined)).toEqual({
      status: 200,
      body: { name: "LIVING-PC", playbackControl: true },
    });
    playbackAllowed = false;
    expect(await control("host_get", undefined)).toEqual({
      status: 200,
      body: { name: "LIVING-PC", playbackControl: false },
    });
    expect(await control("host_get", undefined, "pc")).toEqual({
      status: 404,
    });
  });

  it("playback_get answers the state for the shared workspaces", async () => {
    playbackState.mockReturnValue(state);
    expect(await control("playback_get", undefined)).toEqual({
      status: 200,
      body: state,
    });
    expect(playbackState).toHaveBeenCalledWith(["a"]);
  });

  it("playback_get is 503 while the desktop has no renderer", async () => {
    expect(await control("playback_get", undefined)).toEqual({ status: 503 });
  });

  it("playback_get fails closed on a host path", async () => {
    playbackState.mockReturnValue({
      ...state,
      title: `${ROOT}/clip.mp4`,
    });
    expect(await control("playback_get", undefined)).toEqual({ status: 500 });
  });

  it("playback_command hands a command and the device's name over", async () => {
    for (const command of [
      { type: "play" },
      { type: "pause" },
      { type: "seek", position: 30.5 },
      { type: "volume", volume: 0.2 },
      { type: "muted", muted: true },
      { type: "previous" },
      { type: "next" },
    ]) {
      expect(await control("playback_command", command)).toEqual({
        status: 200,
        body: 1,
      });
      expect(playbackCommand).toHaveBeenLastCalledWith(command, "Pixel");
    }
  });

  it("playback_command refuses what is out of range", async () => {
    for (const command of [
      { type: "seek", position: -1 },
      { type: "seek", position: Number.NaN },
      { type: "volume", volume: 1.5 },
      { type: "muted" },
      { type: "stop" },
      { type: "play_file", file: { workspaceId: "a", fileId: -1 } },
    ])
      expect(await control("playback_command", command)).toEqual({
        status: 400,
      });
    expect(playbackCommand).not.toHaveBeenCalled();
  });

  it("play_file plays a shared video or audio file, with its kind", async () => {
    const video = insertFile(fx.db, fx.rootId, { relPath: "v.mp4" });
    const audio = insertFile(fx.db, fx.rootId, {
      relPath: "a.mp3",
      kind: "audio",
    });
    const play = (fileId: number) =>
      control("playback_command", {
        type: "play_file",
        file: { workspaceId: "a", fileId },
        position: 42,
      });
    expect(await play(video)).toEqual({ status: 200, body: 1 });
    expect(playbackCommand).toHaveBeenLastCalledWith(
      {
        type: "play_file",
        file: { workspaceId: "a", fileId: video },
        position: 42,
        kind: "video",
      },
      "Pixel",
    );
    expect(await play(audio)).toEqual({ status: 200, body: 1 });
    expect(playbackCommand).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "audio" }),
      "Pixel",
    );
  });

  it("play_file is 404 for an image, a missing file and any workspace not shared here", async () => {
    const image = insertFile(fx.db, fx.rootId, {
      relPath: "p.png",
      kind: "image",
    });
    const video = insertFile(fx.db, fx.rootId, { relPath: "v.mp4" });
    for (const [workspaceId, fileId] of [
      ["a", image],
      ["a", 9999],
      ["b", video],
      [ALL_ID, video],
      [collectionTarget("c1"), video],
      [remoteWorkspaceId("p", "a"), video],
    ] as const)
      expect(
        await control("playback_command", {
          type: "play_file",
          file: { workspaceId, fileId },
        }),
      ).toEqual({ status: 404 });
    expect(playbackCommand).not.toHaveBeenCalled();
  });

  it("playback_command is 503 while the desktop has no renderer", async () => {
    playbackCommand.mockReturnValue(null);
    expect(await control("playback_command", { type: "pause" })).toEqual({
      status: 503,
    });
  });
});

describe("a phone's edits", () => {
  const P = "3f2b8c1e-9a4d-4e6f-8b1a-2c3d4e5f6a7b";
  const WRITES = [
    ["file_set_favorite", { favorite: true }],
    ["file_set_rating", { rating: 4 }],
    ["collection_add_file", { collectionId: WATCH_LATER_ID }],
    ["collection_remove_file", { collectionId: WATCH_LATER_ID }],
    ["file_record_open", {}],
    ["file_record_play", { via: "browser" }],
    ["file_save_position", { position: 30, duration: 100, urgent: true }],
  ] as const;
  let id: number;
  beforeEach(() => {
    id = insertFile(fx.db, fx.rootId, { relPath: "x.mp4" });
  });

  const edit = (
    channel: string,
    input: object,
    {
      caller = "phone",
      workspaceId = "a",
    }: { caller?: Caller; workspaceId?: string } = {},
  ) =>
    callRemote(
      fx.deps,
      channel,
      { workspaceId, input: { workspaceId, id, ...input } },
      shared,
      caller,
    );
  const expectUntouched = () => {
    expect(fx.deps.edits.setWatchLater).not.toHaveBeenCalled();
    expect(fx.deps.edits.metaChanged).not.toHaveBeenCalled();
    expect(fx.deps.edits.played).not.toHaveBeenCalled();
    expect(peerForward).not.toHaveBeenCalled();
    expect(fileDetail(fx.db, id)).toMatchObject({
      favorite: 0,
      rating: 0,
      lastAccessedAt: null,
      resumePosition: null,
    });
    expect(plays()).toEqual([]);
  };
  const plays = () =>
    fx.db.prepare("SELECT via, position FROM play_history").all();

  it("sets the favorite and the rating, and reports each", async () => {
    const ok = { status: 200, body: null };
    expect(await edit("file_set_favorite", { favorite: true })).toEqual(ok);
    expect(await edit("file_set_rating", { rating: 4 })).toEqual(ok);
    expect(fileDetail(fx.db, id)).toMatchObject({ favorite: 1, rating: 4 });
    const { metaChanged } = fx.deps.edits;
    expect(metaChanged).toHaveBeenNthCalledWith(1, {
      workspaceId: "a",
      id,
      favorite: 1,
    });
    expect(metaChanged).toHaveBeenNthCalledWith(2, {
      workspaceId: "a",
      id,
      rating: 4,
    });
  });

  it("clears the favorite and the rating", async () => {
    await edit("file_set_favorite", { favorite: true });
    await edit("file_set_rating", { rating: 4 });
    await edit("file_set_favorite", { favorite: false });
    await edit("file_set_rating", { rating: 0 });
    expect(fileDetail(fx.db, id)).toMatchObject({ favorite: 0, rating: 0 });
  });

  it("adds to and removes from Watch Later", async () => {
    const input = { collectionId: WATCH_LATER_ID };
    const ok = { status: 200, body: null };
    const { setWatchLater } = fx.deps.edits;
    expect(await edit("collection_add_file", input)).toEqual(ok);
    expect(setWatchLater).toHaveBeenLastCalledWith("a", id, true);
    expect(await edit("collection_remove_file", input)).toEqual(ok);
    expect(setWatchLater).toHaveBeenLastCalledWith("a", id, false);
  });

  it("records an opened file, without a play", async () => {
    expect(await edit("file_record_open", {})).toEqual({
      status: 200,
      body: null,
    });
    const at = fileDetail(fx.db, id)?.lastAccessedAt;
    expect(at).toEqual(expect.any(Number));
    expect(plays()).toEqual([]);
    expect(fx.deps.edits.played).not.toHaveBeenCalled();
    expect(fx.deps.edits.metaChanged).toHaveBeenCalledWith({
      workspaceId: "a",
      id,
      lastAccessedAt: at,
    });
  });

  it("records a play as the desktop's player does", async () => {
    await edit("file_record_play", { via: "browser" });
    expect(plays()).toEqual([{ via: "browser", position: null }]);
    const at = fileDetail(fx.db, id)?.lastAccessedAt;
    expect(at).toEqual(expect.any(Number));
    expect(fx.deps.edits.played).toHaveBeenCalledWith("a", id);
    expect(fx.deps.edits.metaChanged).toHaveBeenCalledWith({
      workspaceId: "a",
      id,
      lastAccessedAt: at,
    });
  });

  it("saves where playback stopped, and clears it at the end", async () => {
    fx.db.prepare("UPDATE files SET duration = 100 WHERE id = ?").run(id);
    await edit("file_record_play", { via: "browser" });
    const at = { duration: 100, urgent: true };
    await edit("file_save_position", { position: 30, ...at });
    expect(plays()).toEqual([{ via: "browser", position: 30 }]);
    expect(fileDetail(fx.db, id)?.resumePosition).toBe(30);
    expect(fx.deps.edits.metaChanged).toHaveBeenLastCalledWith({
      workspaceId: "a",
      id,
      resumePosition: 30,
      progress: 0.3,
    });
    await edit("file_save_position", { position: 100, ended: true, ...at });
    expect(fileDetail(fx.db, id)?.resumePosition).toBeNull();
    expect(fx.deps.edits.metaChanged).toHaveBeenLastCalledWith({
      workspaceId: "a",
      id,
      resumePosition: null,
      progress: null,
    });
  });

  it("holds a routine position for the next one, and tells no window", async () => {
    await edit("file_save_position", { position: 30, duration: 100 });
    expect(fileDetail(fx.db, id)?.resumePosition).toBeNull();
    fx.deps.positions.flush();
    expect(fileDetail(fx.db, id)?.resumePosition).toBe(30);
    expect(fx.deps.edits.metaChanged).not.toHaveBeenCalled();
  });

  it("refuses a play elsewhere and a position out of range", async () => {
    expect(await edit("file_record_play", { via: "external" })).toEqual({
      status: 400,
    });
    for (const position of [-1, MAX_MEDIA_SEC + 1])
      expect(await edit("file_save_position", { position })).toEqual({
        status: 400,
      });
    expectUntouched();
  });

  it.each(WRITES)("%s is 404 for a paired PC", async (channel, input) => {
    expect(await edit(channel, input, { caller: "pc" })).toEqual({
      status: 404,
    });
    expectUntouched();
  });

  it.each(WRITES)(
    "%s is 404 for a file that does not exist",
    async (channel, input) => {
      expect(await edit(channel, { ...input, id: 9999 })).toEqual({
        status: 404,
      });
      expectUntouched();
    },
  );

  it.each(WRITES)(
    "%s is 404 for a file deleted since the phone listed it",
    async (channel, input) => {
      fx.db.prepare("UPDATE files SET deleted_at = 1 WHERE id = ?").run(id);
      expect(await edit(channel, input)).toEqual({ status: 404 });
      fx.db.prepare("UPDATE files SET deleted_at = NULL WHERE id = ?").run(id);
      expectUntouched();
    },
  );

  it.each(WRITES)(
    "%s is 404 outside one shared workspace of the host",
    async (channel, input) => {
      const remote = remoteWorkspaceId(P, "ab12");
      peerList = sharedPeers(
        { shareAll: true, sharedWorkspaceIds: [] },
        [
          {
            id: P,
            name: "study-pc",
            status: "online",
            lastConnectedAt: 1,
            collapsed: false,
            allId: remoteWorkspaceId(P, ALL_ID),
            workspaces: [{ id: remote, name: "Movies" }],
            collections: [],
          },
        ],
        true,
      );
      shared = ["a", "b"];
      for (const workspaceId of [ALL_ID, collectionTarget("c1"), remote])
        expect(await edit(channel, input, { workspaceId })).toEqual({
          status: 404,
        });
      shared = [];
      expect(await edit(channel, input)).toEqual({ status: 404 });
      expectUntouched();
    },
  );

  it("refuses a rating outside 0 to 5 and any other collection", async () => {
    for (const rating of [-1, 6, 2.5])
      expect(await edit("file_set_rating", { rating })).toEqual({
        status: 400,
      });
    for (const channel of ["collection_add_file", "collection_remove_file"])
      expect(await edit(channel, { collectionId: "c1" })).toEqual({
        status: 400,
      });
    expectUntouched();
  });
});

describe("callRemote with ALL_ID", () => {
  type SearchReq = { targets: { id: string }[]; query: SearchQuery };
  let all: ReturnType<typeof setupAll>;

  // Three registered workspaces with one file each; the query client runs the
  // real cross-workspace merge so the rows show which workspaces were searched.
  function setupAll() {
    const cores: Record<string, Core> = {};
    for (const id of ["a", "b", "c"]) {
      const { db, rootId } = newDb();
      insertFile(db, rootId, {
        relPath: id === "a" ? "sub/a.mp4" : `${id}.mp4`,
      });
      cores[id] = { db, root: `/ws/${id}` } as Core;
    }
    const run = vi.fn(async (req: SearchReq) =>
      searchWorkspaces(
        req.targets.map((t) => ({ id: t.id, core: cores[t.id] })),
        req.query,
      ),
    );
    const deps: RemoteDeps = {
      ws: {
        byId: (id) => cores[id] ?? null,
        list: () => [
          { id: ALL_ID, path: "", label: "All", active: true },
          ...["a", "b", "c"].map((id) => ({
            id,
            path: `/ws/${id}`,
            label: id.toUpperCase(),
            active: false,
          })),
        ],
      },
      queryClient: { run } as unknown as RemoteDeps["queryClient"],
      theme: () => null,
      css: () => null,
      home: () => ({
        show: true,
        startOnHome: false,
        resumePlayback: true,
        unreadable: [],
        layout: null,
        collections: [],
      }),
      logo: () => "data:image/png;base64,AAA",
      isScanning: () => false,
      collections: () => [],
      peers: { shared: () => [], forward: vi.fn() },
      edits: { setWatchLater: vi.fn(), played: vi.fn(), metaChanged: vi.fn() },
      positions: new PositionWriter(() => {}),
      hostName: fx.deps.hostName,
      playback: fx.deps.playback,
    };
    return { deps, run };
  }

  beforeEach(() => {
    all = setupAll();
  });

  const search = (shared: readonly string[], query: SearchQuery = {}) =>
    callRemote(
      all.deps,
      "files_search",
      { workspaceId: ALL_ID, input: { query } },
      shared,
      "phone",
    );
  const rowsOf = (r: CallResult) =>
    (r as { body: SearchResult }).body.items.map((f) => f.workspaceId).sort();

  it("lists All first when two or more are shared", async () => {
    const ids = async (shared: readonly string[]) => {
      const r = await callRemote(
        all.deps,
        "workspaces_list",
        {},
        shared,
        "phone",
      );
      return (r as { body: { workspaces: { id: string }[] } }).body.workspaces;
    };
    expect(await ids(["a", "b"])).toEqual([
      { id: ALL_ID, label: "All" },
      { id: "a", label: "A" },
      { id: "b", label: "B" },
    ]);
    expect((await ids(["a"])).map((w) => w.id)).toEqual(["a"]);
  });

  it("searches every shared workspace for ALL_ID", async () => {
    const r = await search(["a", "b"]);
    expect(r.status).toBe(200);
    expect(rowsOf(r)).toEqual(["a", "b"]);
  });

  it("never searches an unshared workspace through ALL_ID", async () => {
    const byId = vi.spyOn(all.deps.ws, "byId");
    const r = await search(["a", "b"]);
    expect(byId).not.toHaveBeenCalledWith("c");
    expect(rowsOf(r)).not.toContain("c");
    const req = all.run.mock.calls[0]?.[0];
    expect(req?.targets.map((t) => t.id).sort()).toEqual(["a", "b"]);
  });

  it("skips a shared workspace that cannot be opened", async () => {
    const r = await search(["a", "b", "gone"]);
    expect(r.status).toBe(200);
    expect(rowsOf(r)).toEqual(["a", "b"]);
  });

  it("keeps Home from a phone with share all on", async () => {
    const list = [
      { id: HOME_ID, path: "", label: "Home", active: false },
      ...all.deps.ws.list(),
    ];
    all.deps.ws.list = () => list;
    const shared = sharedIds({ shareAll: true, sharedWorkspaceIds: [] }, list);
    const listed = await callRemote(
      all.deps,
      "workspaces_list",
      { input: undefined },
      shared,
      "phone",
    );
    expect(
      (
        listed as { body: { workspaces: { id: string }[] } }
      ).body.workspaces.map((w) => w.id),
    ).toEqual([ALL_ID, "a", "b", "c"]);
    expect(
      await callRemote(
        all.deps,
        "files_search",
        { workspaceId: HOME_ID, input: { query: {} } },
        shared,
        "phone",
      ),
    ).toEqual({ status: 404 });
  });

  it("refuses ALL_ID with fewer than two shared", async () => {
    expect(await search(["a"])).toEqual({ status: 404 });
    expect(await search([])).toEqual({ status: 404 });
    expect(all.run).not.toHaveBeenCalled();
  });

  it("drops folder for ALL_ID", async () => {
    // "sub" exists only in a; a folder path means nothing across workspaces.
    const r = await search(["a", "b"], {
      folder: { path: "sub", recursive: true },
    });
    expect(rowsOf(r)).toEqual(["a", "b"]);
    expect(all.run.mock.calls[0]?.[0].query.folder).toBeUndefined();
  });

  it("refuses ALL_ID on file_get", async () => {
    const r = await callRemote(
      all.deps,
      "file_get",
      { workspaceId: ALL_ID, input: { id: 1, workspaceId: ALL_ID } },
      ["a", "b"],
      "phone",
    );
    expect(r).toEqual({ status: 404 });
  });
});

describe("callRemote with a collection", () => {
  type Req = {
    targets: { id: string }[];
    query: SearchQuery;
    refs?: { workspaceId: string; fileId: number }[];
  };
  let places = 0;
  const item = (workspaceId: string, fileId: number) => ({
    workspaceId,
    fileId,
    addedAt: 1,
    position: places++,
  });
  let items: ReturnType<typeof item>[];
  let c: ReturnType<typeof setupCollections>;

  // Workspaces a, b, c hold files 1..4.mp4 in file-backed DBs (a read-only
  // connection needs an on-disk file). The query client is the real
  // QueryExecutor, so refs and manual-order routing run as on the host.
  let dir = "";
  let exec: QueryExecutor;
  const dbs: DB[] = [];
  function setupCollections() {
    dir = mkdtempSync(path.join(tmpdir(), "meguri-remote-coll-"));
    const cores: Record<string, Core> = {};
    const ids: Record<string, number[]> = {};
    for (const id of ["a", "b", "c"]) {
      const dbPath = path.join(dir, `${id}.sqlite`);
      const libraryPath = path.join(dir, `${id}-lib.sqlite`);
      const db = openDb(dbPath, libraryPath);
      dbs.push(db);
      const rootId = upsertScanRoot(db, `/ws/${id}`, `hash-${id}`);
      ids[id] = [1, 2, 3, 4].map((i) =>
        insertFile(db, rootId, { relPath: `${id}${i}.mp4`, root: `/ws/${id}` }),
      );
      cores[id] = { db, root: `/ws/${id}`, dbPath, libraryPath } as Core;
    }
    exec = new QueryExecutor();
    const run = vi.fn(async (req: QueryRequest) => exec.run(req));
    const deps: RemoteDeps = {
      ws: {
        byId: (id) => cores[id] ?? null,
        list: () =>
          ["a", "b", "c"].map((id) => ({
            id,
            path: `/ws/${id}`,
            label: id.toUpperCase(),
            active: false,
          })),
      },
      queryClient: { run } as unknown as RemoteDeps["queryClient"],
      theme: () => null,
      css: () => null,
      home: () => ({
        show: true,
        startOnHome: false,
        resumePlayback: true,
        unreadable: [],
        layout: null,
        collections: [],
      }),
      logo: () => "data:image/png;base64,AAA",
      isScanning: () => false,
      collections: () => [
        { id: "c1", name: "Mix", items, createdAt: 1, updatedAt: 2 },
      ],
      peers: { shared: () => [], forward: vi.fn() },
      edits: { setWatchLater: vi.fn(), played: vi.fn(), metaChanged: vi.fn() },
      positions: new PositionWriter(() => {}),
      hostName: fx.deps.hostName,
      playback: fx.deps.playback,
    };
    return { deps, run, ids };
  }

  afterEach(() => {
    exec.closeAll();
    for (const db of dbs.splice(0)) db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  beforeEach(() => {
    c = setupCollections();
    places = 0;
    items = [
      item("c", c.ids.c[0]),
      item("b", c.ids.b[3]),
      item("a", c.ids.a[1]),
      item("b", c.ids.b[0]),
      item("a", c.ids.a[3]),
      item("a", c.ids.a[0]),
    ];
  });

  const call = (
    channel: string,
    workspaceId: string,
    shared: readonly string[],
    input?: unknown,
  ) => callRemote(c.deps, channel, { workspaceId, input }, shared, "phone");
  const search = (shared: readonly string[], query: SearchQuery = {}) =>
    call("files_search", "collection:c1", shared, { query });
  const reqOf = () => c.run.mock.calls.at(-1)?.[0] as Req;
  const bodyOf = (r: CallResult) => (r as { body: SearchResult }).body;

  it("searches the shared targets with the shared items only, no folder", async () => {
    const r = await search(["a", "b"], {
      folder: { path: "sub", recursive: true },
    });
    expect(r.status).toBe(200);
    expect(reqOf().targets.map((t) => t.id)).toEqual(["a", "b"]);
    expect(reqOf().refs).toEqual([
      { workspaceId: "b", fileId: c.ids.b[3], position: 1 },
      { workspaceId: "a", fileId: c.ids.a[1], position: 2 },
      { workspaceId: "b", fileId: c.ids.b[0], position: 3 },
      { workspaceId: "a", fileId: c.ids.a[3], position: 4 },
      { workspaceId: "a", fileId: c.ids.a[0], position: 5 },
    ]);
    expect(reqOf().query.folder).toBeUndefined();
  });

  it("works with a single shared workspace, unlike ALL_ID", async () => {
    const r = await search(["a"], { sort: MANUAL_SORT });
    expect(r.status).toBe(200);
    expect(reqOf().targets.map((t) => t.id)).toEqual(["a"]);
    expect(reqOf().refs).toHaveLength(3);
    expect(bodyOf(r).items.map((f) => f.relPath)).toEqual([
      "a2.mp4",
      "a4.mp4",
      "a1.mp4",
    ]);
  });

  it("is 404 for an unknown collection and for one with nothing shared", async () => {
    expect(await call("files_search", "collection:nope", ["a"], {})).toEqual({
      status: 404,
    });
    expect(await search([])).toEqual({ status: 404 });
    items = [item("c", c.ids.c[0])];
    expect(await search(["a", "b"])).toEqual({ status: 404 });
    expect(c.run).not.toHaveBeenCalled();
  });

  it("is 404 on a channel that is not marked all", async () => {
    const r = await call("file_get", "collection:c1", ["a"], {
      id: 1,
      workspaceId: "collection:c1",
    });
    expect(r).toEqual({ status: 404 });
  });

  it("follows an unshare on the next call", async () => {
    await search(["a", "b"]);
    expect(reqOf().refs?.some((x) => x.workspaceId === "b")).toBe(true);
    await search(["a"]);
    expect(reqOf().refs?.some((x) => x.workspaceId === "b")).toBe(false);
    expect(reqOf().targets.map((t) => t.id)).toEqual(["a"]);
  });

  it("answers 404 for the stale ID of a collection that is now fully unshared", async () => {
    items = [item("b", c.ids.b[0])];
    expect((await search(["b"])).status).toBe(200);
    expect(await search(["a"])).toEqual({ status: 404 });
  });

  it("a host path in a collection search result still fails closed", async () => {
    c.run.mockResolvedValueOnce({
      items: [{ relPath: "/ws/a/secret.mp4" }],
      nextCursor: null,
    } as never);
    expect(await search(["a"])).toEqual({ status: 500 });
  });

  it("workspaces_list fails closed when a collection name holds a host root", async () => {
    c.deps.collections = () => [
      { id: "c1", name: "/ws/a/x", items, createdAt: 1, updatedAt: 2 },
    ];
    expect(await call("workspaces_list", "a", ["a"])).toEqual({ status: 500 });
  });

  it("tags_list_all runs over the shared targets without refs", async () => {
    c.run.mockResolvedValueOnce({ tags: [], truncated: false });
    const r = await call("tags_list_all", "collection:c1", ["a", "b"], {
      allWorkspaces: false,
    });
    expect(r.status).toBe(200);
    expect(reqOf().targets.map((t) => t.id)).toEqual(["a", "b"]);
    expect(reqOf().refs).toBeUndefined();
  });

  it("passes refs to every channel that takes them and drops folder", async () => {
    const folder = { path: "sub", recursive: true };
    const cases: [string, unknown, unknown][] = [
      ["files_random", { query: { folder } }, []],
      [
        "timeline_counts",
        { query: { folder }, axis: "btime" },
        { days: [], undated: 0 },
      ],
      [
        "activity_days",
        {
          query: { folder },
          metric: "played",
          from: "2026-01-01",
          to: "2026-01-31",
        },
        { days: [] },
      ],
      ["graph_build", { query: { folder } }, emptyGraph],
    ];
    for (const [ch, input, answer] of cases) {
      c.run.mockResolvedValueOnce(answer as never);
      const r = await call(ch, "collection:c1", ["a"], input);
      expect(r.status, ch).toBe(200);
      expect(
        reqOf().targets.map((t) => t.id),
        ch,
      ).toEqual(["a"]);
      expect(reqOf().refs, ch).toHaveLength(3);
      expect(reqOf().query.folder, ch).toBeUndefined();
    }
  });

  it("passes on the files already shown, of the shared workspaces only", async () => {
    c.run.mockResolvedValueOnce([] as never);
    const r = await call("files_random", "collection:c1", ["a"], {
      shown: [
        { workspaceId: "a", fileId: 1 },
        { workspaceId: "b", fileId: 2 },
        { workspaceId: "remote:x:a", fileId: 3 },
      ],
    });
    expect(r.status).toBe(200);
    expect(c.run.mock.lastCall?.[0]).toMatchObject({
      shown: [{ workspaceId: "a", fileId: 1 }],
    });
  });

  it("pages a manual-order search over the filtered refs, every item once", async () => {
    const seen: string[] = [];
    let cursor: SearchResult["nextCursor"] = null;
    for (let guard = 0; guard < 10; guard++) {
      const r = await search(["a", "b"], {
        sort: MANUAL_SORT,
        limit: 2,
        cursor: cursor ?? undefined,
      });
      const body = bodyOf(r);
      seen.push(...body.items.map((f) => f.relPath));
      cursor = body.nextCursor;
      if (cursor == null) break;
    }
    expect(seen).toEqual(["b4.mp4", "a2.mp4", "b1.mp4", "a4.mp4", "a1.mp4"]);
  });

  it("goes on where it was when what was shown has left the collection", async () => {
    const page = async (cursor?: SearchResult["nextCursor"]) =>
      bodyOf(
        await search(["a", "b"], {
          sort: MANUAL_SORT,
          limit: 2,
          cursor: cursor ?? undefined,
        }),
      );
    const first = await page();
    const shown = first.items.map((f) => `${f.workspaceId}:${f.id}`);
    items = items.filter(
      (i) => !shown.includes(`${i.workspaceId}:${i.fileId}`),
    );
    const second = await page(first.nextCursor);
    expect(second.items.map((f) => f.relPath)).toEqual(["b1.mp4", "a4.mp4"]);
  });
});

describe("containsHostPath", () => {
  it("does not flag a root that is only a segment of a relative path", () => {
    expect(
      containsHostPath({ relPath: "project/data/clip.mp4" }, ["/data"]),
    ).toBe(false);
    expect(containsHostPath("my/media-files", ["/media"])).toBe(false);
  });

  it("treats any non-path character before a root as a boundary", () => {
    for (const [v, root] of [
      ["file:///data/x", "/data"],
      ["file:///C:/Users/a/x", "C:/Users/a"],
      ["\\\\?\\C:\\Users\\a\\x", "C:\\Users\\a"],
      ["a|/data/x", "/data"],
      ["?p=/data/x", "/data"],
      ["x%/data/y", "/data"],
    ] as const)
      expect(containsHostPath(v, [root]), v).toBe(true);
    expect(containsHostPath("über/data/x", ["/data"])).toBe(false);
  });

  it("flags a root used as a path", () => {
    expect(containsHostPath({ p: "/data/x.mp4" }, ["/data"])).toBe(true);
    expect(containsHostPath("see /data/x", ["/data"])).toBe(true);
    expect(containsHostPath('at "/data"', ["/data/"])).toBe(true);
    expect(containsHostPath("C:\\Users\\a\\x.mp4", ["C:\\Users\\a"])).toBe(
      true,
    );
  });
});

describe("the read-only channels for a paired PC", () => {
  const scoped = [
    "files_random",
    "tags_list_all",
    "workspace_stats",
    "timeline_counts",
    "graph_build",
    "activity_days",
    "history_list",
    "duplicates_list",
    "missing_files_list",
  ] as const;
  const inputs: Partial<Record<(typeof scoped)[number], unknown>> = {
    files_random: {},
    timeline_counts: { query: {}, axis: "btime" },
    graph_build: { query: {} },
    activity_days: {
      query: {},
      metric: "played",
      from: "2026-01-01",
      to: "2026-01-31",
    },
  };
  const inputOf = (ch: (typeof scoped)[number]) => inputs[ch];
  const callScoped = (
    ch: (typeof scoped)[number],
    workspaceId: string,
    sharedIds: readonly string[],
  ) =>
    callRemote(
      fx.deps,
      ch,
      { workspaceId, input: inputOf(ch) },
      sharedIds,
      "phone",
    );
  type Req = { targets: { id: string }[]; query?: { folder?: string } };
  const answer = (ch: (typeof scoped)[number]) => {
    const body =
      ch === "files_random"
        ? []
        : ch === "tags_list_all"
          ? { tags: [], truncated: false }
          : ch === "graph_build"
            ? emptyGraph
            : ch === "timeline_counts"
              ? { days: [{ day: "2026-01-02", count: 2 }], undated: 1 }
              : ch === "activity_days"
                ? { days: [{ date: "2026-01-02", count: 2 }] }
                : ch === "history_list"
                  ? { items: [], nextCursor: null }
                  : ch === "duplicates_list"
                    ? { groups: [], fileCount: 0, truncated: false }
                    : ch === "missing_files_list"
                      ? { items: [], total: 0, scanning: false }
                      : { fileCount: 3, lastScanAt: null };
    fx.run.mockResolvedValueOnce(
      (ch === "missing_files_list" ? { items: [], total: 0 } : body) as never,
    );
    return body;
  };

  for (const ch of scoped) {
    it(`${ch} answers for a shared workspace only`, async () => {
      const body = answer(ch);
      expect(await callScoped(ch, "a", ["a"])).toEqual({ status: 200, body });
      const req = fx.run.mock.calls[0] as unknown as [Req];
      expect(req[0].targets.map((t) => t.id)).toEqual(["a"]);
      expect(await callScoped(ch, "b", ["a"])).toEqual({ status: 404 });
      expect(await callScoped(ch, "zzz", ["a"])).toEqual({ status: 404 });
    });

    it(`${ch} over ALL_ID needs two shared workspaces and uses only them`, async () => {
      expect(await callScoped(ch, ALL_ID, ["a"])).toEqual({ status: 404 });
      expect(await callScoped(ch, ALL_ID, [])).toEqual({ status: 404 });
      const body = answer(ch);
      expect(await callScoped(ch, ALL_ID, ["a", "b"])).toEqual({
        status: 200,
        body,
      });
      const req = fx.run.mock.calls[0] as unknown as [Req];
      expect(req[0].targets.map((t) => t.id)).toEqual(["a", "b"]);
    });
  }

  it("files_random drops a folder scope across workspaces", async () => {
    answer("files_random");
    await callRemote(
      fx.deps,
      "files_random",
      {
        workspaceId: ALL_ID,
        input: { query: { folder: { path: "x", recursive: true } } },
      },
      ["a", "b"],
      "phone",
    );
    const req = fx.run.mock.calls[0] as unknown as [Req];
    expect(req[0].query?.folder).toBeUndefined();
  });

  it("timeline_counts, graph_build and activity_days drop a folder scope across workspaces", async () => {
    const folder = { path: "x", recursive: true };
    for (const [ch, input] of [
      ["graph_build", { query: { folder } }],
      ["timeline_counts", { query: { folder }, axis: "btime" }],
      [
        "activity_days",
        {
          query: { folder },
          metric: "played",
          from: "2026-01-01",
          to: "2026-01-02",
        },
      ],
    ] as const) {
      fx.run.mockClear();
      fx.run.mockResolvedValueOnce(
        (ch === "graph_build" ? emptyGraph : { days: [], undated: 0 }) as never,
      );
      await callRemote(
        fx.deps,
        ch,
        { workspaceId: ALL_ID, input },
        ["a", "b"],
        "phone",
      );
      const req = fx.run.mock.calls[0] as unknown as [Req];
      expect(req[0].query?.folder, ch).toBeUndefined();
    }
  });

  it("missing_files_list leaves out a workspace being scanned and says so", async () => {
    scanning.add("b");
    fx.run.mockResolvedValueOnce({ items: [], total: 0 } as never);
    const r = await callRemote(
      fx.deps,
      "missing_files_list",
      { workspaceId: ALL_ID },
      ["a", "b"],
      "phone",
    );
    expect(r).toEqual({
      status: 200,
      body: { items: [], total: 0, scanning: true },
    });
    const req = fx.run.mock.calls[0] as unknown as [Req];
    expect(req[0].targets.map((t) => t.id)).toEqual(["a"]);
  });

  it("history_list leaves the cursor as the host wrote it", async () => {
    const query = { cursor: { at: 5, id: 1, ws: "a" } };
    fx.run.mockResolvedValueOnce({ items: [], nextCursor: null });
    await callRemote(
      fx.deps,
      "history_list",
      { workspaceId: "a", input: { query } },
      ["a"],
      "phone",
    );
    const req = fx.run.mock.calls[0] as unknown as [{ query: unknown }];
    expect(req[0].query).toEqual(query);
  });

  it("tags_list_all ignores allWorkspaces", async () => {
    answer("tags_list_all");
    const r = await callRemote(
      fx.deps,
      "tags_list_all",
      { workspaceId: "a", input: { allWorkspaces: true } },
      ["a", "b"],
      "phone",
    );
    expect(r.status).toBe(200);
    const req = fx.run.mock.calls[0] as unknown as [Req];
    expect(req[0].targets.map((t) => t.id)).toEqual(["a"]);
  });

  it("file_photo_details and file_subtitles are bound to one shared workspace", async () => {
    const id = insertFile(fx.db, fx.rootId, {
      relPath: "p.jpg",
      kind: "image",
    });
    const photo = (ws: string, sharedIds: readonly string[]) =>
      callRemote(
        fx.deps,
        "file_photo_details",
        { workspaceId: ws, input: { id, workspaceId: ws } },
        sharedIds,
        "phone",
      );
    // The file is not on disk, which the detail view reports as unreadable.
    expect(await photo("a", ["a"])).toEqual({
      status: 200,
      body: { status: "unreadable" },
    });
    expect(await photo("b", ["a"])).toEqual({ status: 404 });
    expect(await photo(ALL_ID, ["a", "b"])).toEqual({ status: 404 });
    const subtitles = (ws: string) =>
      callRemote(
        fx.deps,
        "file_subtitles",
        {
          workspaceId: ws,
          input: { id, workspaceId: ws, track: 0, windowStart: 0 },
        },
        ["a"],
        "phone",
      );
    // Not a video: the local handler's error becomes a 500, never a body.
    expect(await subtitles("a")).toEqual({ status: 500 });
    expect(await subtitles("b")).toEqual({ status: 404 });
  });

  it("none of them writes to the workspace DB", async () => {
    const id = insertFile(fx.db, fx.rootId, {
      relPath: "w.jpg",
      kind: "image",
    });
    const dump = () =>
      JSON.stringify(
        ["files", "file_meta", "bookmarks", "play_history"].flatMap((t) => {
          try {
            return fx.db.prepare(`SELECT * FROM ${t}`).all();
          } catch {
            return [];
          }
        }),
      );
    const before = dump();
    for (const ch of scoped) {
      answer(ch);
      await callScoped(ch, "a", ["a"]);
    }
    await callRemote(
      fx.deps,
      "file_photo_details",
      { workspaceId: "a", input: { id, workspaceId: "a" } },
      ["a"],
      "phone",
    );
    await callRemote(
      fx.deps,
      "file_subtitles",
      {
        workspaceId: "a",
        input: { id, workspaceId: "a", track: 0, windowStart: 0 },
      },
      ["a"],
      "phone",
    );
    expect(dump()).toBe(before);
  });

  it("a host root in an answer fails closed", async () => {
    fx.run.mockResolvedValueOnce({
      tags: [{ name: `${ROOT}/x` }],
      truncated: false,
    } as never);
    expect((await callScoped("tags_list_all", "a", ["a"])).status).toBe(500);
  });
});

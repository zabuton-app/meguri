import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerRecord } from "../../core/appConfig.js";
import {
  INVOKE_CHANNELS,
  PRELOAD_INVOKE_CHANNELS,
} from "../../../shared/ipc/channelNames.js";
import {
  MAX_PAGE_SIZE,
  SearchResultSchema,
} from "../../../shared/ipc/schema.js";
import { ALL_ID, remoteWorkspaceId } from "../../../shared/workspaceIds.js";
import { PeerError, type PeerClient } from "../client.js";
import type { PeerMonitor } from "../monitor.js";

const ipcHandlers = vi.hoisted(
  () => new Map<string, (event: unknown, raw: unknown) => unknown>(),
);
const stored = vi.hoisted(() => ({ items: [] as unknown[] }));
vi.mock("electron", () => ({
  app: { getPath: () => os.tmpdir() },
  dialog: {},
  ipcMain: {
    handle: (channel: string, fn: (event: unknown, raw: unknown) => unknown) =>
      ipcHandlers.set(channel, fn),
  },
}));
vi.mock("../../core/appConfig.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../core/appConfig.js")>()),
  loadConfig: () => ({ peers: { enabled: true, items: stored.items } }),
}));

const { handle, installPeerRouter } = await import("../../core/ipcHandler.js");
const { setRendererIndex } = await import("../../core/appUrl.js");
const { PEER_ROUTES, createPeerRouter, mapWorkspaceIds } =
  await import("../router.js");
const { registerWorkspaceHandlers } = await import("../../ipc/workspaces.js");

const index = path.join(os.tmpdir(), "meguri-app", "renderer", "index.html");
setRendererIndex(index);
const fromApp = { senderFrame: { url: pathToFileURL(index).href } };
const invoke = (channel: string, raw?: unknown) =>
  ipcHandlers.get(channel)!(fromApp, raw);

const REFUSED = "Not available on a remote workspace";
const P = "3f2b8c1e-9a4d-4e6f-8b1a-2c3d4e5f6a7b";
const COL = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const ACTIVE = remoteWorkspaceId(P, "ab12");

function peer(): PeerRecord {
  return {
    id: P,
    name: "study-pc",
    addresses: ["10.0.0.2"],
    port: 7777,
    fingerprint: "FP",
    lastGoodAddress: null,
    token: { scheme: "plain", value: "t" },
    workspaces: [
      { id: "ab12", name: "Movies" },
      { id: "cd34", name: "Music" },
    ],
    collections: [
      { id: COL, name: "Favorites", emoji: "x", locked: false, count: 3 },
    ],
    lastConnectedAt: null,
    collapsed: false,
  };
}

function row(workspaceId: string, extra: Record<string, unknown> = {}) {
  return {
    id: 7,
    workspaceId,
    relPath: "a.mp4",
    kind: "video",
    ext: "mp4",
    size: 1,
    width: null,
    height: null,
    duration: null,
    rating: 0,
    favorite: 0,
    thumbStatus: "done",
    hasThumb: 1,
    capturedAt: null,
    btime: null,
    addedAt: 0,
    lastAccessedAt: null,
    resumePosition: null,
    progress: null,
    ...extra,
  };
}

function setup() {
  const state: { active: { peerId: string; hostId: string } | null } = {
    active: { peerId: P, hostId: "ab12" },
  };
  const call = vi.fn<PeerClient["call"]>(async () => ({
    items: [row("ab12")],
    nextCursor: null,
  }));
  const client = { call } as unknown as PeerClient;
  const monitor = {
    client: vi.fn((): PeerClient | null => client),
    status: vi.fn(() => "online"),
    report: vi.fn(),
  };
  const onForeignWorkspace = vi.fn();
  const router = createPeerRouter({
    ws: { activeRemote: () => state.active },
    monitor: monitor as unknown as PeerMonitor,
    peers: () => [peer()],
    mediaBase: () => "http://127.0.0.1:1234",
    isDevMode: () => false,
    onForeignWorkspace,
  });
  return { state, call, monitor, router, onForeignWorkspace };
}

const value = async (r: Promise<{ value: unknown }> | null) => (await r!).value;

describe("PEER_ROUTES", () => {
  it("classifies every invoke channel", () => {
    expect(Object.keys(PEER_ROUTES).sort()).toEqual(
      [...INVOKE_CHANNELS, ...PRELOAD_INVOKE_CHANNELS].sort(),
    );
  });
});

describe("createPeerRouter", () => {
  it("forwards files_search to the host and maps its answer", async () => {
    const { call, router } = setup();
    const input = { query: { text: "cat" } };
    const out = await value(router.route("files_search", input));
    expect(call).toHaveBeenCalledWith("files_search", "ab12", input);
    expect(out).toEqual({ items: [row(ACTIVE)], nextCursor: null });
  });

  it("rewrites every workspaceId and refuses a foreign one", async () => {
    const { call, monitor, router } = setup();
    call.mockResolvedValueOnce({
      items: [row("cd34", { absPath: "/host/a.mp4", secret: 1 })],
      nextCursor: null,
      extra: true,
    });
    await expect(
      value(router.route("files_search", { query: {} })),
    ).resolves.toEqual({
      items: [row(remoteWorkspaceId(P, "cd34"))],
      nextCursor: null,
    });

    call.mockResolvedValueOnce({
      tags: [
        {
          namespace: "",
          name: "x",
          qualified: "x",
          fileCount: 1,
          bySource: [],
          pipelineOwned: false,
          workspaceIds: ["ab12", "cd34"],
        },
      ],
      truncated: false,
    });
    const tags = (await value(router.route("tags_list_all", undefined))) as {
      tags: { workspaceIds: string[] }[];
    };
    expect(tags.tags[0].workspaceIds).toEqual([
      ACTIVE,
      remoteWorkspaceId(P, "cd34"),
    ]);

    call.mockResolvedValueOnce({ items: [row("ff99")], nextCursor: null });
    await expect(
      value(router.route("files_search", { query: {} })),
    ).rejects.toThrow("study-pc");
    expect(monitor.report).toHaveBeenCalledWith(P, "bad_response");
  });

  it("asks for a fresh list when an answer names a workspace not stored", async () => {
    const { call, router, onForeignWorkspace } = setup();
    // An answer that fails its schema is not about the list.
    call.mockResolvedValueOnce({ nonsense: true });
    await expect(
      value(router.route("files_search", { query: {} })),
    ).rejects.toThrow("study-pc");
    expect(onForeignWorkspace).not.toHaveBeenCalled();

    call.mockResolvedValueOnce({ items: [row("ff99")], nextCursor: null });
    await expect(
      value(router.route("files_search", { query: {} })),
    ).rejects.toThrow("study-pc");
    expect(onForeignWorkspace).toHaveBeenCalledWith(P);
  });

  it("refuses an answer with more rows than a page holds", async () => {
    const { call, monitor, router } = setup();
    call.mockResolvedValueOnce({
      items: Array.from({ length: MAX_PAGE_SIZE + 1 }, () => row("ab12")),
      nextCursor: null,
    });
    await expect(
      value(router.route("files_search", { query: {} })),
    ).rejects.toThrow("study-pc");
    expect(monitor.report).toHaveBeenCalledWith(P, "bad_response");
  });

  it("stops checking a wrong answer at its first problem", async () => {
    const { call, monitor, router } = setup();
    // A full parse would build an issue for every wrong row.
    const safeParse = vi.spyOn(SearchResultSchema, "safeParse");
    const parse = vi.spyOn(SearchResultSchema, "parse");
    call.mockResolvedValueOnce({
      items: Array.from({ length: MAX_PAGE_SIZE }, () => ({ id: "x" })),
      nextCursor: null,
    });
    await expect(
      value(router.route("files_search", { query: {} })),
    ).rejects.toThrow("study-pc");
    expect(monitor.report).toHaveBeenCalledWith(P, "bad_response");
    expect(safeParse).not.toHaveBeenCalled();
    expect(parse).not.toHaveBeenCalled();
    safeParse.mockRestore();
    parse.mockRestore();
  });

  it("sends file_get with the host's workspace ID in the input too", async () => {
    const { call, router } = setup();
    call.mockResolvedValueOnce(null);
    const out = await value(
      router.route("file_get", { id: 7, workspaceId: ACTIVE }),
    );
    expect(out).toBeNull();
    expect(call).toHaveBeenCalledWith("file_get", "ab12", {
      id: 7,
      workspaceId: "ab12",
    });
  });

  it("refuses a writer on a remote workspace without calling the host", async () => {
    const { call, router } = setup();
    await expect(
      value(
        router.route("file_set_rating", {
          id: 7,
          workspaceId: ACTIVE,
          rating: 5,
        }),
      ),
    ).rejects.toThrow("Not available on a remote workspace");
    await expect(
      value(
        router.route("files_bulk_meta", {
          targets: [
            { workspaceId: "0123abcd", fileIds: [1] },
            { workspaceId: ACTIVE, fileIds: [7] },
          ],
          favorite: true,
        }),
      ),
    ).rejects.toThrow("Not available on a remote workspace");
    expect(call).not.toHaveBeenCalled();
  });

  it("forwards the timeline, activity, history, duplicates and missing views", async () => {
    const { call, router } = setup();
    const ids = [
      [
        "timeline_counts",
        { query: {}, axis: "btime" },
        { days: [], undated: 0 },
      ],
      [
        "activity_days",
        { query: {}, metric: "played", from: "2026-01-01", to: "2026-01-02" },
        { days: [] },
      ],
      [
        "history_list",
        {},
        {
          items: [
            row("cd34", {
              historyId: 1,
              playedAt: 2,
              via: "browser",
              position: null,
              playCount: 1,
            }),
          ],
          nextCursor: null,
        },
      ],
      [
        "duplicates_list",
        undefined,
        {
          groups: [{ contentHash: "h", size: 1, files: [row("cd34")] }],
          fileCount: 1,
          truncated: false,
        },
      ],
      [
        "missing_files_list",
        undefined,
        {
          items: [row("cd34", { deletedAt: 1 })],
          total: 1,
          scanning: false,
        },
      ],
    ] as const;
    for (const [ch, input, answer] of ids) {
      call.mockResolvedValueOnce(answer);
      const out = JSON.stringify(await value(router.route(ch, input)));
      expect(call).toHaveBeenLastCalledWith(ch, "ab12", input);
      expect(out, ch).not.toContain('"workspaceId":"cd34"');
      if (JSON.stringify(answer).includes("cd34"))
        expect(out).toContain(remoteWorkspaceId(P, "cd34"));
    }
  });

  it("forwards graph_build and maps the workspace table to remote IDs", async () => {
    const { call, router } = setup();
    const graph = (workspaces: string[]) => ({
      workspaces,
      files: {
        ws: [0, 1],
        id: [1, 2],
        metaKey: ["m1", "m2"],
        relPath: ["a.mp4", "b.mp3"],
        kind: ["video", "audio"],
        duration: [null, null],
        hasThumb: [true, false],
        plays: [0, 3],
      },
      tags: { namespace: [""], name: ["x"] },
      edgeSets: [],
      totalFiles: 2,
      truncated: false,
    });
    const input = { query: {} };
    call.mockResolvedValueOnce(graph(["ab12", "cd34"]));
    const out = (await value(router.route("graph_build", input))) as ReturnType<
      typeof graph
    >;
    expect(call).toHaveBeenLastCalledWith("graph_build", "ab12", input);
    expect(out.workspaces).toEqual([
      remoteWorkspaceId(P, "ab12"),
      remoteWorkspaceId(P, "cd34"),
    ]);
    expect(out.files.ws).toEqual([0, 1]);
  });

  it("fails a graph naming a workspace the host never shared", async () => {
    const { call, router, onForeignWorkspace } = setup();
    call.mockResolvedValueOnce({
      workspaces: ["ff99"],
      files: {
        ws: [0],
        id: [1],
        metaKey: ["m"],
        relPath: ["a"],
        kind: ["video"],
        duration: [null],
        hasThumb: [true],
        plays: [0],
      },
      tags: { namespace: [], name: [] },
      edgeSets: [],
      totalFiles: 1,
      truncated: false,
    });
    await expect(
      value(router.route("graph_build", { query: {} })),
    ).rejects.toThrow("study-pc");
    expect(onForeignWorkspace).toHaveBeenCalledWith(P);
  });

  it("mapWorkspaceIds leaves objects under a workspaces key alone", () => {
    const seen: string[] = [];
    const map = (id: string) => (seen.push(id), `m:${id}`);
    const list = [{ id: "ab12", name: "Movies" }];
    expect(mapWorkspaceIds({ workspaces: list }, map)).toEqual({
      workspaces: list,
    });
    expect(seen).toEqual([]);
    expect(mapWorkspaceIds({ workspaces: ["a", "b"] }, map)).toEqual({
      workspaces: ["m:a", "m:b"],
    });
  });

  it("refuses history_clear and missing_files_purge on a remote workspace", async () => {
    const { call, router } = setup();
    await expect(
      value(router.route("history_clear", undefined)),
    ).rejects.toThrow("Not available on a remote workspace");
    await expect(
      value(
        router.route("missing_files_purge", {
          targets: [{ workspaceId: ACTIVE, fileIds: [1] }],
        }),
      ),
    ).rejects.toThrow("Not available on a remote workspace");
    expect(call).not.toHaveBeenCalled();
  });

  it("answers file_record_play without a call", async () => {
    const { call, router } = setup();
    await expect(
      value(
        router.route("file_record_play", {
          id: 7,
          workspaceId: ACTIVE,
          via: "browser",
        }),
      ),
    ).resolves.toBeUndefined();
    expect(call).not.toHaveBeenCalled();
  });

  it("answers app_status without a call", async () => {
    const { call, router } = setup();
    const status = await value(router.route("app_status", undefined));
    expect(status).toMatchObject({
      root: "Movies",
      ready: true,
      workspaceId: ACTIVE,
      mediaBase: "http://127.0.0.1:1234",
      remote: {
        peerId: P,
        host: "study-pc",
        workspace: "Movies",
        status: "online",
        shared: true,
      },
    });
    expect(call).not.toHaveBeenCalled();
  });

  it("forwards a search over an open remote collection and maps its rows", async () => {
    const { state, call, router, onForeignWorkspace } = setup();
    state.active = { peerId: P, hostId: `collection:${COL}` };
    call.mockResolvedValueOnce({
      items: [row("ab12"), row("cd34")],
      nextCursor: null,
    });
    const input = { query: { text: "cat" } };
    await expect(value(router.route("files_search", input))).resolves.toEqual({
      items: [row(ACTIVE), row(remoteWorkspaceId(P, "cd34"))],
      nextCursor: null,
    });
    expect(call).toHaveBeenCalledWith(
      "files_search",
      `collection:${COL}`,
      input,
    );

    // A row of a workspace this PC has not stored asks for a fresh list.
    call.mockResolvedValueOnce({ items: [row("ff99")], nextCursor: null });
    await expect(value(router.route("files_search", input))).rejects.toThrow(
      "study-pc",
    );
    expect(onForeignWorkspace).toHaveBeenCalledWith(P);
  });

  it("names an open remote collection by its stored name", async () => {
    const { state, router } = setup();
    state.active = { peerId: P, hostId: `collection:${COL}` };
    await expect(
      value(router.route("app_status", undefined)),
    ).resolves.toMatchObject({
      root: "Favorites",
      workspaceId: remoteWorkspaceId(P, `collection:${COL}`),
      remote: { workspace: "Favorites", shared: true },
    });
    state.active = {
      peerId: P,
      hostId: "collection:00000000-0000-4000-8000-000000000001",
    };
    await expect(
      value(router.route("app_status", undefined)),
    ).resolves.toMatchObject({ remote: { shared: false } });
  });

  it("refuses collection edits on a remote collection without calling the host", async () => {
    const { state, call, router } = setup();
    state.active = { peerId: P, hostId: `collection:${COL}` };
    const file = { workspaceId: ACTIVE, fileId: 7, collectionId: COL };
    for (const [channel, input] of [
      ["collection_add_file", file],
      ["collection_remove_file", file],
      [
        "collection_reorder_items",
        { collectionId: COL, items: [{ workspaceId: ACTIVE, fileId: 7 }] },
      ],
    ] as const) {
      await expect(value(router.route(channel, input))).rejects.toThrow(
        "Not available on a remote workspace",
      );
    }
    expect(call).not.toHaveBeenCalled();
  });

  it("says when the PC no longer shares the open workspace", async () => {
    const { state, router } = setup();
    state.active = { peerId: P, hostId: "ef56" };
    const status = await value(router.route("app_status", undefined));
    expect(status).toMatchObject({ remote: { shared: false } });
  });

  it("counts All as shared while the PC shares two workspaces", async () => {
    const { state, router } = setup();
    state.active = { peerId: P, hostId: ALL_ID };
    const status = await value(router.route("app_status", undefined));
    expect(status).toMatchObject({ remote: { shared: true } });
  });

  it("leaves a call with no remote target to the local handler", () => {
    const { state, router } = setup();
    expect(
      router.route("file_set_rating", {
        id: 1,
        workspaceId: "0123abcd",
        rating: 1,
      }),
    ).toBeNull();
    state.active = null;
    expect(router.route("files_search", { query: {} })).toBeNull();
    expect(router.route("app_status", undefined)).toBeNull();
    expect(router.route("history_clear", undefined)).toBeNull();
  });

  it("rejects with the host's name when it is offline", async () => {
    const { call, monitor, router } = setup();
    call.mockRejectedValueOnce(new PeerError("offline"));
    await expect(
      value(router.route("workspace_stats", undefined)),
    ).rejects.toThrow("study-pc is offline");
    expect(monitor.report).toHaveBeenCalledWith(P, "offline");
  });

  it("rejects a call the host took too long to answer", async () => {
    const { call, router } = setup();
    call.mockRejectedValueOnce(new PeerError("timeout"));
    await expect(
      value(
        router.route("file_subtitles", {
          id: 7,
          workspaceId: ACTIVE,
          track: 0,
          windowStart: 0,
        }),
      ),
    ).rejects.toThrow("study-pc took too long to answer");
  });

  it("opens no connection when the peer has no client", async () => {
    const { call, monitor, router } = setup();
    monitor.client.mockReturnValueOnce(null);
    await expect(value(router.route("files_random", {}))).rejects.toThrow(
      "study-pc",
    );
    expect(call).not.toHaveBeenCalled();
  });
});

describe("forwardTo", () => {
  it("forwards to the named peer, whichever workspace is active", async () => {
    const { state, call, router } = setup();
    state.active = null;
    call.mockResolvedValueOnce(null);
    const out = await router.forwardTo(
      "file_get",
      remoteWorkspaceId(P, "cd34"),
      { id: 7, workspaceId: remoteWorkspaceId(P, "cd34") },
    );
    expect(out).toBeNull();
    expect(call).toHaveBeenCalledWith("file_get", "cd34", {
      id: 7,
      workspaceId: "cd34",
    });

    const found = await router.forwardTo(
      "files_search",
      remoteWorkspaceId(P, "cd34"),
      { query: {} },
    );
    expect(call).toHaveBeenLastCalledWith("files_search", "cd34", {
      query: {},
    });
    expect(found).toEqual({ items: [row(ACTIVE)], nextCursor: null });
  });

  it("refuses a channel that is not forwarded, and an unknown peer", async () => {
    const { call, router } = setup();
    const id = remoteWorkspaceId(P, "ab12");
    for (const ch of [
      "file_set_rating",
      "workspaces_list",
      "tags_list",
    ] as const)
      await expect(router.forwardTo(ch, id, {})).rejects.toThrow(REFUSED);
    await expect(
      router.forwardTo(
        "files_search",
        remoteWorkspaceId("0f0f0f0f-0000-4000-8000-000000000000", "ab12"),
        { query: {} },
      ),
    ).rejects.toThrow(REFUSED);
    await expect(
      router.forwardTo("files_search", "ab12", { query: {} }),
    ).rejects.toThrow(REFUSED);
    expect(call).not.toHaveBeenCalled();
  });
});

describe("through handle()", () => {
  const { state, call, router } = setup();
  const local = vi.fn(() => ({ items: [], nextCursor: null }));
  const scan = vi.fn(() => "job");
  installPeerRouter(router);
  handle("files_search", local);
  handle("scan_start", scan);

  beforeEach(() => {
    state.active = { peerId: P, hostId: "ab12" };
    local.mockClear();
    scan.mockClear();
  });

  it("a hanging host does not delay a local call", async () => {
    call.mockImplementationOnce(() => new Promise(() => {}));
    let settled = false;
    void Promise.resolve(invoke("files_search", { query: {} })).finally(() => {
      settled = true;
    });
    state.active = null;
    await expect(invoke("files_search", { query: {} })).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
    expect(local).toHaveBeenCalledTimes(1);
    expect(settled).toBe(false);
  });

  it("scan_start starts nothing on a remote workspace", async () => {
    await expect(invoke("scan_start", {})).resolves.toBe("");
    expect(scan).not.toHaveBeenCalled();
  });
});

describe("workspace_switch", () => {
  let switchOn = true;
  const ws = { setActive: vi.fn(), activeId: null as string | null };
  const ctx = {
    ws,
    queryClient: {},
    emit: vi.fn(),
    scans: { start: vi.fn() },
    peers: {
      list: () => stored.items as PeerRecord[],
      enabled: () => switchOn,
    },
  };
  registerWorkspaceHandlers(ctx as never);

  beforeEach(() => {
    stored.items = [peer()];
    switchOn = true;
    ws.setActive.mockClear();
    ctx.emit.mockClear();
    ctx.scans.start.mockClear();
  });

  it("makes a stored peer's workspace active without a scan", async () => {
    await invoke("workspace_switch", { id: ACTIVE });
    expect(ws.setActive).toHaveBeenCalledWith(ACTIVE);
    expect(ctx.scans.start).not.toHaveBeenCalled();
    expect(ctx.emit).toHaveBeenCalledWith("workspace:changed", {
      activeId: null,
    });
  });

  it("ignores an unknown peer or a workspace it does not share", async () => {
    await invoke("workspace_switch", { id: remoteWorkspaceId(P, "ee55") });
    await invoke("workspace_switch", {
      id: remoteWorkspaceId("00000000-0000-4000-8000-000000000000", "ab12"),
    });
    stored.items = [
      { ...peer(), workspaces: [{ id: "ab12", name: "Movies" }] },
    ];
    await invoke("workspace_switch", { id: remoteWorkspaceId(P, "__all__") });
    expect(ws.setActive).not.toHaveBeenCalled();
    expect(ctx.scans.start).not.toHaveBeenCalled();
  });

  it("refuses a peer's workspace while connecting to other PCs is off", async () => {
    switchOn = false;
    await invoke("workspace_switch", { id: ACTIVE });
    expect(ws.setActive).not.toHaveBeenCalled();
    expect(ctx.emit).not.toHaveBeenCalled();
  });

  it("makes a stored remote collection active, and ignores an unknown one", async () => {
    const id = remoteWorkspaceId(P, `collection:${COL}`);
    await invoke("workspace_switch", { id });
    expect(ws.setActive).toHaveBeenCalledWith(id);
    ws.setActive.mockClear();
    await invoke("workspace_switch", {
      id: remoteWorkspaceId(
        P,
        "collection:00000000-0000-4000-8000-000000000001",
      ),
    });
    expect(ws.setActive).not.toHaveBeenCalled();
  });

  it("makes a peer's All active when it shares two or more", async () => {
    const all = remoteWorkspaceId(P, "__all__");
    await invoke("workspace_switch", { id: all });
    expect(ws.setActive).toHaveBeenCalledWith(all);
  });
});

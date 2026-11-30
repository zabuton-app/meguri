import { beforeEach, describe, expect, it, vi } from "vitest";
import { REMOTE_THEME_TOKENS } from "../../../shared/remoteTheme.js";
import type { RemoteTheme } from "../../../shared/ipc/schema.js";
import type { Core } from "../../core/index.js";
import { insertFile, newDb } from "../../core/__tests__/helpers.js";
import {
  callRemote,
  containsHostPath,
  REMOTE_CHANNELS,
  type RemoteDeps,
} from "../channels.js";

vi.mock("../../core/logger.js", () => ({
  scopedLog: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }),
  default: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

const ROOT = "/fake/root";
let fx: ReturnType<typeof setup>;
let themeReport: RemoteTheme | null = null;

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
        { id: "all", path: "", label: "All", active: false },
        { id: "a", path: ROOT, label: "A", active: true },
        { id: "b", path: "/other/root", label: "B", active: false },
      ],
    },
    queryClient: { run } as unknown as RemoteDeps["queryClient"],
    theme: () => themeReport,
  };
  return { db, rootId, run, deps };
}

beforeEach(() => {
  themeReport = null;
  fx = setup();
  shared = ["a"];
});

let shared: readonly string[] = ["a"];
const call = (channel: string, body: unknown) =>
  callRemote(fx.deps, channel, body, shared);

describe("callRemote", () => {
  it("theme_get needs no workspaceId and returns the host's theme", async () => {
    expect(await call("theme_get", {})).toEqual({
      status: 200,
      body: null,
    });
    themeReport = {
      appearance: "light",
      vars: Object.fromEntries(
        REMOTE_THEME_TOKENS.map((t) => [t, "rgb(1, 2, 3)"]),
      ) as RemoteTheme["vars"],
    };
    expect(await call("theme_get", {})).toEqual({
      status: 200,
      body: themeReport,
    });
  });

  it("an unknown channel is 404", async () => {
    for (const ch of ["workspace_remove", "open_folder", "__proto__"])
      expect(await call(ch, { workspaceId: "a" })).toEqual({ status: 404 });
  });

  it("exposes exactly the four channels", () => {
    expect(Object.keys(REMOTE_CHANNELS).sort()).toEqual([
      "file_get",
      "files_search",
      "theme_get",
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
      body: { workspaces: [{ id: "a", label: "A" }] },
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
    expect(r).toEqual({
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
    expect(r).toEqual({
      status: 200,
      body: { workspaces: [{ id: "b", label: "B" }] },
    });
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

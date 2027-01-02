import { describe, expect, it, vi } from "vitest";
import { en } from "@/i18n/locales/en";
import {
  createRemoteBridge,
  NotPairedError,
  NotSharedError,
  selectedWorkspace,
} from "../bridge";

function setup(res: Response = Response.json({ ok: 1 })) {
  const fetch = vi.fn(async () => res);
  const bridge = createRemoteBridge({
    fetch,
    origin: "https://192.168.0.5:8443",
    workspaceId: () => "ws-1",
  });
  return { fetch, bridge };
}

function bodyOf(fetch: { mock: { calls: unknown[][] } }) {
  const init = fetch.mock.calls[0][1] as { body: string };
  return JSON.parse(init.body) as { workspaceId?: string };
}

describe("remote bridge", () => {
  it("app_status is answered locally with the page origin", async () => {
    const { fetch, bridge } = setup();
    await expect(bridge.invoke("app_status")).resolves.toEqual({
      root: null,
      ready: true,
      initError: null,
      initErrorKind: null,
      mediaBase: "https://192.168.0.5:8443",
      workspaceId: "ws-1",
      devMode: false,
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("calls post to /api/call with the selected workspace and X-Meguri", async () => {
    const { fetch, bridge } = setup(Response.json([{ id: 1 }]));
    await expect(bridge.invoke("media_list", { q: "a" })).resolves.toEqual([
      { id: 1 },
    ]);
    expect(fetch).toHaveBeenCalledWith("/api/call/media_list", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", "X-Meguri": "1" },
      body: JSON.stringify({ workspaceId: "ws-1", input: { q: "a" } }),
    });
  });

  it("lets a saved position outlive the page", async () => {
    const { fetch, bridge } = setup();
    await bridge.invoke("file_save_position", { id: 5, workspaceId: "b" });
    expect(fetch).toHaveBeenCalledWith(
      "/api/call/file_save_position",
      expect.objectContaining({ keepalive: true }),
    );
  });

  it("sends the input's workspaceId when it names one", async () => {
    const { fetch, bridge } = setup();
    await bridge.invoke("file_get", { id: 5, workspaceId: "b" });
    const body = bodyOf(fetch);
    expect(body.workspaceId).toBe("b");
  });

  it("sends the selected workspace otherwise", async () => {
    const { fetch, bridge } = setup();
    await bridge.invoke("files_search", { q: "a" });
    const body = bodyOf(fetch);
    expect(body.workspaceId).toBe("ws-1");
  });

  it("401 rejects with NotPairedError", async () => {
    const { bridge } = setup(new Response("x", { status: 401 }));
    await expect(bridge.invoke("media_list")).rejects.toBeInstanceOf(
      NotPairedError,
    );
  });

  it("404 rejects with NotSharedError", async () => {
    const { bridge } = setup(new Response("x", { status: 404 }));
    await expect(bridge.invoke("media_list")).rejects.toBeInstanceOf(
      NotSharedError,
    );
  });

  it("an error never includes the response body", async () => {
    const { bridge } = setup(
      new Response("/home/me/secret.mp4", { status: 500 }),
    );
    const err = await bridge.invoke("media_list").catch((e: Error) => e);
    expect((err as Error).message).toBe("HTTP 500");
    expect((err as Error).message).not.toContain("secret");
  });

  it("on() is a no-op and dropping a workspace is refused", async () => {
    const { bridge } = setup();
    expect(bridge.on("x", () => {})()).toBeUndefined();
    await expect(
      bridge.addDroppedWorkspace(new File([], "a")),
    ).rejects.toThrow();
  });

  it("exposes the app's name for {app} in the strings", async () => {
    const { bridge } = setup();
    const { appName } =
      await vi.importActual<typeof import("@/lib/appName")>("@/lib/appName");
    (window as unknown as { api: unknown }).api = bridge;
    try {
      for (const key of ["phone.loadFailed", "phone.nothingShared"] as const) {
        const text = (en[key] as string).replace("{app}", appName());
        expect(text).toContain("Meguri");
      }
    } finally {
      delete (window as unknown as { api?: unknown }).api;
    }
  });

  it("the workspace sent follows the last choice, not localStorage", async () => {
    selectedWorkspace.set("b");
    localStorage.setItem("meguri-phone-workspace", "c");
    const fetch = vi.fn(async () => Response.json({}));
    // The page's own bridge reads selectedWorkspace.
    const bridge = createRemoteBridge({
      fetch,
      origin: "https://x",
      workspaceId: () => selectedWorkspace.get(),
    });
    await bridge.invoke("media_list");
    const init = (fetch.mock.calls[0] as unknown as [string, RequestInit])[1];
    const sent = JSON.parse(init.body as string) as { workspaceId: string };
    expect(sent.workspaceId).toBe("b");
    selectedWorkspace.set(null);
  });
});

describe("selectedWorkspace", () => {
  it("sends Home's calls to the workspace Home stands for", () => {
    selectedWorkspace.set("__home__");
    selectedWorkspace.setHomeScope("ws1");
    expect(selectedWorkspace.get()).toBe("__home__");
    expect(selectedWorkspace.scope()).toBe("ws1");
    selectedWorkspace.set("ws2");
    expect(selectedWorkspace.scope()).toBe("ws2");
    selectedWorkspace.set(null);
    selectedWorkspace.setHomeScope(null);
  });
});

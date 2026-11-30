import { describe, expect, it, vi } from "vitest";
import { createRemoteBridge, NotPairedError, NotSharedError } from "../bridge";

function setup(res: Response = Response.json({ ok: 1 })) {
  const fetch = vi.fn(async () => res);
  const bridge = createRemoteBridge({
    fetch,
    origin: "https://192.168.0.5:8443",
    workspaceId: () => "ws-1",
  });
  return { fetch, bridge };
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
});

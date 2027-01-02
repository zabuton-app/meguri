import { describe, expect, it } from "vitest";
import { ALL_ID } from "@/ipc/client";
import { COLLECTION_ID_PREFIX, HOME_ID } from "@shared/workspaceIds";
import { fileWorkspaceId } from "../fileWorkspace";

describe("fileWorkspaceId", () => {
  it("takes the workspace the URL names", () => {
    expect(fileWorkspaceId("ws-b", "ws-a")).toBe("ws-b");
  });

  it("falls back to the active workspace", () => {
    expect(fileWorkspaceId(null, "ws-a")).toBe("ws-a");
    expect(fileWorkspaceId(null, undefined)).toBe("");
  });

  it("does not fall back to Home, All or a collection", () => {
    expect(fileWorkspaceId(null, ALL_ID)).toBe("");
    expect(fileWorkspaceId(null, HOME_ID)).toBe("");
    expect(fileWorkspaceId(null, `${COLLECTION_ID_PREFIX}c1`)).toBe("");
  });

  it("does not fall back to another PC's All, but does to its workspace", () => {
    const peer = "3f2b8c1e-9a4d-4e6f-8b1a-2c3d4e5f6a7b";
    expect(fileWorkspaceId(null, `remote:${peer}:${ALL_ID}`)).toBe("");
    expect(fileWorkspaceId(null, `remote:${peer}:ab12`)).toBe(
      `remote:${peer}:ab12`,
    );
  });
});

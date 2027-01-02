import { describe, expect, it } from "vitest";
import { ChannelInputs } from "../../../shared/ipc/channels.js";
import {
  ALL_ID,
  HOME_ID,
  MAX_WORKSPACE_ID,
  collectionIdOf,
  collectionTarget,
  isCollectionId,
  WATCH_LATER_ID,
  parseRemoteWorkspaceId,
  remoteWorkspaceId,
  spansEveryWorkspace,
} from "../../../shared/workspaceIds.js";

const PEER = "6f1c2d3e-4a5b-4c6d-8e7f-0123456789ab";

describe("remote workspace IDs", () => {
  it("round-trips a workspace ID", () => {
    const id = remoteWorkspaceId(PEER, "ab12");
    expect(parseRemoteWorkspaceId(id)).toEqual({
      peerId: PEER,
      hostId: "ab12",
    });
  });

  it("round-trips the All view", () => {
    const id = remoteWorkspaceId(PEER, ALL_ID);
    expect(parseRemoteWorkspaceId(id)).toEqual({
      peerId: PEER,
      hostId: ALL_ID,
    });
  });

  it.each(["remote:x:ab12", `remote:${PEER}:../x`, "ab12", "collection:1"])(
    "rejects %s",
    (id) => {
      expect(parseRemoteWorkspaceId(id)).toBeNull();
    },
  );
});

describe("remote collection IDs", () => {
  const COLL = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a";

  it("parses a remote collection ID", () => {
    expect(parseRemoteWorkspaceId(`remote:${PEER}:collection:${COLL}`)).toEqual(
      { peerId: PEER, hostId: `collection:${COLL}` },
    );
    expect(
      parseRemoteWorkspaceId(`remote:${PEER}:collection:watch-later`),
    ).toEqual({ peerId: PEER, hostId: "collection:watch-later" });
  });

  it.each(["", "../x", "ab12", COLL.toUpperCase()])(
    "rejects the malformed collection host ID %j",
    (c) => {
      expect(
        parseRemoteWorkspaceId(`remote:${PEER}:collection:${c}`),
      ).toBeNull();
    },
  );

  it("fits MAX_WORKSPACE_ID", () => {
    const id = remoteWorkspaceId(PEER, collectionTarget(COLL));
    expect(id.length).toBeLessThanOrEqual(MAX_WORKSPACE_ID);
    expect(ChannelInputs.workspace_switch.safeParse({ id }).success).toBe(true);
  });

  it("collectionIdOf", () => {
    expect(collectionIdOf("collection:abc")).toBe("abc");
    expect(collectionIdOf("abc")).toBeNull();
  });
});

describe("isCollectionId", () => {
  it("accepts Watch Later and a lowercase UUID only", () => {
    expect(isCollectionId(WATCH_LATER_ID)).toBe(true);
    expect(isCollectionId(PEER)).toBe(true);
    expect(isCollectionId(PEER.toUpperCase())).toBe(false);
    expect(isCollectionId("ab12")).toBe(false);
    expect(isCollectionId("")).toBe(false);
  });
});

describe("spansEveryWorkspace", () => {
  it("is true for Home and All alone", () => {
    expect(spansEveryWorkspace(HOME_ID)).toBe(true);
    expect(spansEveryWorkspace(ALL_ID)).toBe(true);
    for (const id of [
      "ab12",
      collectionTarget(WATCH_LATER_ID),
      remoteWorkspaceId(PEER, ALL_ID),
      null,
      undefined,
    ]) {
      expect(spansEveryWorkspace(id)).toBe(false);
    }
  });
});

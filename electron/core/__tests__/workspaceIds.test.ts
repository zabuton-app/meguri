import { describe, expect, it } from "vitest";
import {
  ALL_ID,
  parseRemoteWorkspaceId,
  remoteWorkspaceId,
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

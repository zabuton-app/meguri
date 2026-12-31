import { describe, expect, it } from "vitest";
import { remoteWorkspaceId } from "@shared/workspaceIds";
import { canPlayOnPc } from "../remote/canPlayOnPc";

const localWorkspaceId = "0123456789abcdef";
const otherPcWorkspaceId = remoteWorkspaceId(
  "3f1c2a9e-7b4d-4e8a-9c1f-2d6b8a0e4c73",
  "abcdef0123456789",
);

describe("canPlayOnPc", () => {
  it("allows video and audio from the host's own workspace when control is on", () => {
    const host = { playbackControl: true };
    expect(
      canPlayOnPc(host, { workspaceId: localWorkspaceId, kind: "video" }),
    ).toBe(true);
    expect(
      canPlayOnPc(host, { workspaceId: localWorkspaceId, kind: "audio" }),
    ).toBe(true);
  });

  it("refuses images", () => {
    expect(
      canPlayOnPc(
        { playbackControl: true },
        { workspaceId: localWorkspaceId, kind: "image" },
      ),
    ).toBe(false);
  });

  it("refuses when the host does not allow control or is not known yet", () => {
    expect(
      canPlayOnPc(
        { playbackControl: false },
        { workspaceId: localWorkspaceId, kind: "video" },
      ),
    ).toBe(false);
    expect(
      canPlayOnPc(null, { workspaceId: localWorkspaceId, kind: "video" }),
    ).toBe(false);
  });

  it("refuses files from another PC's workspace", () => {
    expect(
      canPlayOnPc(
        { playbackControl: true },
        { workspaceId: otherPcWorkspaceId, kind: "video" },
      ),
    ).toBe(false);
  });
});

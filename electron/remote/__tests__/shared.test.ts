import { describe, expect, it } from "vitest";
import { ALL_ID } from "../../../shared/workspaceIds.js";
import { sharedIds } from "../shared.js";

const all = [{ id: ALL_ID }, { id: "a" }, { id: "b" }];

describe("sharedIds", () => {
  it("lists the checked workspaces that still exist", () => {
    expect(
      sharedIds({ shareAll: false, sharedWorkspaceIds: ["a", "gone"] }, all),
    ).toEqual(["a"]);
  });

  it("lists every registered workspace, never ALL_ID, when share all is on", () => {
    expect(sharedIds({ shareAll: true, sharedWorkspaceIds: [] }, all)).toEqual([
      "a",
      "b",
    ]);
  });

  it("never lists ALL_ID even when it was checked", () => {
    expect(
      sharedIds({ shareAll: false, sharedWorkspaceIds: [ALL_ID] }, all),
    ).toEqual([]);
  });
});

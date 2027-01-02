import { describe, expect, it } from "vitest";
import {
  ALL_ID,
  HOME_ID,
  WATCH_LATER_ID,
} from "../../../shared/workspaceIds.js";
import type { UserCollectionConfig } from "../../core/collectionStore.js";
import { collectionRefs, sharedCollections, sharedIds } from "../shared.js";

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

describe("sharedIds with Home in the rail", () => {
  const withHome = [{ id: HOME_ID }, ...all];

  it("never lists HOME_ID when share all is on", () => {
    expect(
      sharedIds({ shareAll: true, sharedWorkspaceIds: [] }, withHome),
    ).toEqual(["a", "b"]);
  });

  it("never lists HOME_ID even when it was checked", () => {
    expect(
      sharedIds({ shareAll: false, sharedWorkspaceIds: [HOME_ID] }, withHome),
    ).toEqual([]);
  });
});

describe("sharedCollections", () => {
  const item = (workspaceId: string, fileId: number) => ({
    workspaceId,
    fileId,
    addedAt: 1,
    position: fileId,
  });
  const col = (
    id: string,
    items: UserCollectionConfig["items"],
    locked?: boolean,
  ): UserCollectionConfig => ({
    id,
    name: id,
    items,
    createdAt: 1,
    updatedAt: 2,
    locked,
  });
  const cols = [
    col(WATCH_LATER_ID, [], true),
    col("mixed", [item("a", 1), item("b", 2)]),
    col("hidden", [item("b", 3)]),
  ];

  it("lists a collection with one shared item, with only that item", () => {
    const out = sharedCollections(cols, ["a"]);
    expect(out.find((c) => c.id === "mixed")?.items).toEqual([item("a", 1)]);
  });

  it("leaves out a collection whose items are all unshared", () => {
    expect(sharedCollections(cols, ["a"]).map((c) => c.id)).not.toContain(
      "hidden",
    );
  });

  it("lists Watch Later with no items when one workspace is shared", () => {
    const wl = sharedCollections(cols, ["a"]).find(
      (c) => c.id === WATCH_LATER_ID,
    );
    expect(wl?.items).toEqual([]);
  });

  it("lists nothing, Watch Later included, when nothing is shared", () => {
    expect(sharedCollections(cols, [])).toEqual([]);
  });

  it("keeps the host's order and locked, and sets active false", () => {
    const out = sharedCollections(cols, ["a", "b"]);
    expect(out.map((c) => c.id)).toEqual([WATCH_LATER_ID, "mixed", "hidden"]);
    expect(out.map((c) => c.locked)).toEqual([true, false, false]);
    expect(out.every((c) => c.active === false)).toBe(true);
  });

  it("collectionRefs gives null when a collection is not listed", () => {
    expect(collectionRefs(cols, "nope", ["a"])).toBeNull();
    expect(collectionRefs(cols, "hidden", ["a"])).toBeNull();
  });

  it("collectionRefs gives the shared refs, and [] for an empty Watch Later", () => {
    expect(collectionRefs(cols, "mixed", ["a"])).toEqual([
      { workspaceId: "a", fileId: 1, position: 1 },
    ]);
    expect(collectionRefs(cols, WATCH_LATER_ID, ["a"])).toEqual([]);
  });
});

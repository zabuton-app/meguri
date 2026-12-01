import { describe, expect, it } from "vitest";
import type { FileRow } from "@/ipc/types";
import { neighborOf } from "../neighbors";

const r = (workspaceId: string, id: number) =>
  ({ workspaceId, id }) as unknown as FileRow;
const rows = [r("a", 1), r("a", 2), r("b", 1)];

describe("neighborOf", () => {
  it("steps forward and back by workspace and id", () => {
    expect(neighborOf(rows, { workspaceId: "a", id: 2 }, 1, false)).toEqual({
      workspaceId: "b",
      id: 1,
    });
    expect(neighborOf(rows, { workspaceId: "b", id: 1 }, -1, false)).toEqual({
      workspaceId: "a",
      id: 2,
    });
  });
  it("asks for more only at the last row going forward", () => {
    expect(neighborOf(rows, { workspaceId: "b", id: 1 }, 1, true)).toBe("more");
    expect(neighborOf(rows, { workspaceId: "b", id: 1 }, 1, false)).toBeNull();
    expect(neighborOf(rows, { workspaceId: "a", id: 1 }, -1, true)).toBeNull();
  });
  it("gives null for a file not in the list", () => {
    expect(neighborOf(rows, { workspaceId: "c", id: 1 }, 1, true)).toBeNull();
  });
});

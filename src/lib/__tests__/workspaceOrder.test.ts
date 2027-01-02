import { describe, expect, it } from "vitest";
import type { WorkspaceInfo } from "@/ipc/types";
import { ALL_ID, HOME_ID } from "@shared/workspaceIds";
import { withWorkspaceOrder } from "../workspaceOrder";

const ws = (id: string): WorkspaceInfo => ({
  id,
  path: "",
  label: id,
  active: false,
});

describe("withWorkspaceOrder", () => {
  it("reorders the workspaces and keeps Home and All in front", () => {
    const list = [HOME_ID, ALL_ID, "a", "b"].map(ws);
    expect(withWorkspaceOrder(list, ["b", "a"]).map((w) => w.id)).toEqual([
      HOME_ID,
      ALL_ID,
      "b",
      "a",
    ]);
  });
});

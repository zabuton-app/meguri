// #770: the slides Discovery showed this session, sent with the next draw.
import { beforeEach, describe, expect, it } from "vitest";
import { DISCOVER_SHOWN_MAX } from "@shared/discover";
import { markShown, resetShownForTest, shownThisSession } from "../utils";

describe("Discovery's shown files", () => {
  beforeEach(() => resetShownForTest());

  it("records each shown file once, by workspace", () => {
    markShown({ id: 1, workspaceId: "a" });
    markShown({ id: 1, workspaceId: "b" });
    markShown({ id: 1, workspaceId: "a" });
    expect(shownThisSession()).toEqual([
      { workspaceId: "b", fileId: 1 },
      { workspaceId: "a", fileId: 1 },
    ]);
  });

  it("keeps only the latest files the channel accepts", () => {
    for (let i = 0; i <= DISCOVER_SHOWN_MAX; i++)
      markShown({ id: i, workspaceId: "a" });
    const refs = shownThisSession();
    expect(refs).toHaveLength(DISCOVER_SHOWN_MAX);
    expect(refs[0].fileId).toBe(1);
    expect(refs.at(-1)?.fileId).toBe(DISCOVER_SHOWN_MAX);
  });
});

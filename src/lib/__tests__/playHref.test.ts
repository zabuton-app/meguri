import { expect, it } from "vitest";
import { playHref } from "../playHref";

it("omits the query for a fresh pass or zero seconds", () => {
  expect(playHref()).toBe("/play");
  expect(playHref({ t: 0 })).toBe("/play");
});

it("uses workspace-qualified file keys and restores the playback position", () => {
  const resume = { workspaceId: "home", fileId: 7 };
  const start = { workspaceId: "away", fileId: 8 };
  expect(playHref({ resume })).toBe("/play?resume=home%3A7");
  expect(playHref({ start, t: 42 })).toBe("/play?start=away%3A8&t=42");
});

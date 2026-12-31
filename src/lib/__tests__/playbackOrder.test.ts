import { expect, it } from "vitest";
import { keepPlaybackOrder, walksPlaybackOrder } from "../playbackOrder";

it.each([
  ["from=player", true],
  ["order=playback", true],
  ["", false],
  ["from=list&order=folder", false],
])("reads the playback order from %s", (query, expected) => {
  expect(walksPlaybackOrder(new URLSearchParams(query))).toBe(expected);
});

it("carries playback order forward without losing other parameters", () => {
  const params = new URLSearchParams("order=folder&page=2");
  keepPlaybackOrder(params);
  expect(walksPlaybackOrder(params)).toBe(true);
  expect(params.get("page")).toBe("2");
});

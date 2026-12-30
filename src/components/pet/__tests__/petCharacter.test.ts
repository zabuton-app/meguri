import { describe, expect, it } from "vitest";
import { petBox } from "../petCharacter";

const robot = { id: "meguri:robot", name: "Robot", url: "u", rows: 9 } as const;

describe("petBox", () => {
  it.each([
    ["small", 48, 40, 2],
    ["medium", 72, 60, 3],
    ["large", 96, 80, 4],
  ] as const)("keeps the zabuton's %s size", (size, width, height, unit) => {
    expect(petBox("zabuton", size)).toEqual({ width, height, unit });
  });

  it.each([
    ["small", 72, 78, 3],
    ["medium", 96, 104, 4],
    ["large", 144, 156, 6],
  ] as const)("sizes a sheet pet %s", (size, width, height, unit) => {
    expect(petBox(robot, size)).toEqual({ width, height, unit });
  });
});

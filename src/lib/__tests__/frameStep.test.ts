import { describe, expect, it } from "vitest";
import { frameKeyStep, frameSeconds } from "@/lib/frameStep";

describe("frameSeconds", () => {
  it("is one frame at the file's rate", () => {
    expect(frameSeconds(25)).toBe(1 / 25);
  });

  it("assumes 30 fps when the rate is unknown", () => {
    expect(frameSeconds(null)).toBe(1 / 30);
    expect(frameSeconds(undefined)).toBe(1 / 30);
    expect(frameSeconds(0)).toBe(1 / 30);
  });
});

describe("frameKeyStep", () => {
  const press = (key: string, code: string, shiftKey = false) =>
    new KeyboardEvent("keydown", { key, code, shiftKey });

  it("reads , and . as back and forward", () => {
    expect(frameKeyStep(press(",", "Comma"))).toBe(-1);
    expect(frameKeyStep(press(".", "Period"))).toBe(1);
  });

  it("leaves the speed keys alone", () => {
    expect(frameKeyStep(press("<", "Comma", true))).toBeNull();
    expect(frameKeyStep(press(">", "Period", true))).toBeNull();
  });
});

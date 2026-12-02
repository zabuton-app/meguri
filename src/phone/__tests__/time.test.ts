import { describe, expect, it } from "vitest";
import { clock } from "../player/time";

describe("clock", () => {
  it("formats minutes and hours", () => {
    expect(clock(0, false)).toBe("0:00");
    expect(clock(65.9, false)).toBe("1:05");
    expect(clock(3723, true)).toBe("1:02:03");
    expect(clock(65, true)).toBe("1:05");
  });
});

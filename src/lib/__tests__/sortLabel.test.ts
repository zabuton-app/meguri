import { describe, expect, it } from "vitest";
import { sortPickerKeys } from "../sortLabel";

describe("sortPickerKeys", () => {
  it("offers the added date only while it is the sort in use", () => {
    expect(sortPickerKeys("name", false)).not.toContain("addedAt");
    expect(sortPickerKeys("addedAt", false)).toContain("addedAt");
  });

  it("offers the manual order only where one exists", () => {
    expect(sortPickerKeys("name", false)).not.toContain("manual");
    expect(sortPickerKeys("name", true)).toContain("manual");
  });
});

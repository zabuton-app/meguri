import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const html = fs.readFileSync(
  path.resolve(__dirname, "../../../phone.html"),
  "utf8",
);

describe("phone.html", () => {
  it("turns off pinch and double-tap zoom", () => {
    const viewport = /<meta\s+name="viewport"\s+content="([^"]+)"/.exec(
      html.replace(/\s+/g, " "),
    )?.[1];
    expect(viewport).toContain("maximum-scale=1");
    expect(viewport).toContain("user-scalable=no");
    expect(viewport).toContain("width=device-width");
  });
});

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadStaticFiles } from "../static.js";

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "meguri-static-"));
  await fs.mkdir(path.join(dir, "assets"));
  await fs.writeFile(path.join(dir, "index.html"), "<html></html>");
  await fs.writeFile(path.join(dir, "assets", "app-1.js"), "x()");
  await fs.writeFile(path.join(dir, "assets", "notes.txt"), "no");
  await fs.writeFile(path.join(dir, "secret.exe"), "no");
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe("loadStaticFiles", () => {
  it("serves index.html at / and /pair", async () => {
    const files = await loadStaticFiles(dir);
    for (const p of ["/", "/pair", "/index.html"]) {
      const f = files.get(p);
      expect(f?.body.toString()).toBe("<html></html>");
      expect(f?.type).toBe("text/html; charset=utf-8");
    }
  });

  it("serves an asset with its content type", async () => {
    const files = await loadStaticFiles(dir);
    const f = files.get("/assets/app-1.js");
    expect(f?.body.toString()).toBe("x()");
    expect(f?.type).toBe("text/javascript; charset=utf-8");
  });

  it("serves the icons as PNG", async () => {
    await fs.mkdir(path.join(dir, "icons"));
    await fs.writeFile(path.join(dir, "icons", "dark-512.png"), "png");
    const files = await loadStaticFiles(dir);
    expect(files.get("/icons/dark-512.png")?.type).toBe("image/png");
  });

  it("paths outside the build are 404", async () => {
    const files = await loadStaticFiles(dir);
    for (const p of [
      "/assets/../x",
      "/%2e%2e/x",
      "/assets/..%2fx",
      "//etc/passwd",
      "/assets/",
      "/nope.js",
    ])
      expect(files.get(p)).toBeNull();
  });

  it("unknown extensions are not served", async () => {
    const files = await loadStaticFiles(dir);
    expect(files.get("/secret.exe")).toBeNull();
    expect(files.get("/assets/notes.txt")).toBeNull();
  });
});

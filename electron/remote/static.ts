// The phone app's build, read into memory once. Requests are answered by an
// exact lookup in this map, so no request path is ever joined onto a
// directory and a traversal has nothing to reach.
import fs from "node:fs/promises";
import path from "node:path";

export interface StaticFiles {
  get(urlPath: string): { body: Buffer; type: string } | null;
}

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".json": "application/json",
  ".webp": "image/webp",
};

export async function loadStaticFiles(dir: string): Promise<StaticFiles> {
  const files = new Map<string, { body: Buffer; type: string }>();
  async function walk(rel: string): Promise<void> {
    const entries = await fs.readdir(path.join(dir, rel), {
      withFileTypes: true,
    });
    for (const entry of entries) {
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(child);
      else if (entry.isFile()) {
        const type = TYPES[path.extname(entry.name).toLowerCase()];
        if (!type) continue;
        files.set(`/${child}`, {
          body: await fs.readFile(path.join(dir, child)),
          type,
        });
      }
    }
  }
  await walk("");
  const index = files.get("/index.html");
  if (index) {
    files.set("/", index);
    files.set("/pair", index);
  }
  return { get: (urlPath) => files.get(urlPath) ?? null };
}

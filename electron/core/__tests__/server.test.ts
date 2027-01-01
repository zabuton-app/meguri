// Regression tests for the media HTTP server: URL routing, Range serving, the
// path-confinement guards, and the ffmpeg remux path.
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";
import { execFileSync, type SpawnOptions } from "node:child_process";
import { FFMPEG, FFPROBE } from "../ffmpeg-paths.js";
import { extractMeta } from "../media.js";
import { supportsToneMapping } from "../videoPreview.js";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import type { Server } from "node:http";
import { openDb, nowUnix, type DB } from "../db.js";
import { upsertScanRoot } from "../queries.js";
import { contentDisposition, startServer } from "../server.js";
import {
  PeerError,
  type PeerClient,
  type PeerFailure,
} from "../../peers/client.js";
import { relayPeerMedia } from "../../peers/media.js";
import { dashManifest } from "./helpers.js";
import { CAN_SYMLINK, linkDirSync } from "./symlink.js";
import type { Core } from "../index.js";

// Shorten any wall-clock limit passed to spawn for the backpressure test.
// FFmpeg and the HTTP server still run normally.
const wallClockLimit = vi.hoisted(() => ({ ms: 0 }));
vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return {
    ...actual,
    spawn: (command: string, args: readonly string[], options?: SpawnOptions) =>
      actual.spawn(
        command,
        args,
        wallClockLimit.ms && options?.timeout
          ? { ...options, timeout: wallClockLimit.ms }
          : (options ?? {}),
      ),
  };
});

const WS = "abc123";
const TOKEN = "test-token";
let base: string;
let server: Server;
let db: DB;
let root: string;
let dataDir: string;
let outside: string;

let mediaId: number;
let thumbId: number;
let badThumbId: number;
let outsideMediaId: number;
let symlinkMediaId: number;
let remuxId: number;
let brokenRemuxId: number;
let fifoSrc: string;
/** Where the server's reads come from: files are streamed from an open handle. */
let fileHandleProto: fs.promises.FileHandle;
/** One row per supported audio extension, so contentType() is covered for all of them. */
let audioIds: Record<string, number>;

function insert(
  rel: string,
  absPath: string,
  thumbPath: string | null,
  thumbStatus: string,
  kind: string = "video",
  ext: string = "mp4",
): number {
  const info = db
    .prepare(
      `INSERT INTO files (root_id, rel_path, abs_path, kind, ext, thumb_path, thumb_status, created_at)
       VALUES ((SELECT id FROM scan_roots LIMIT 1), ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(rel, absPath, kind, ext, thumbPath, thumbStatus, nowUnix());
  return Number(info.lastInsertRowid);
}

function authHeader(): Record<string, string> {
  return { "X-Api-Token": TOKEN };
}

function authHeaders(): RequestInit {
  return { headers: authHeader() };
}

/**
 * The lines of an ffprobe report. Windows ends them with CRLF, which a plain
 * split on "\n" would leave on every line but the last (#297).
 */
const probeLines = (out: string): string[] => out.trim().split(/\r?\n/);

/**
 * Remove a fixture clip once ffmpeg has let go of it. Windows refuses to
 * unlink a file a child process still holds open, which an unlink right after
 * the requests are destroyed can race. The clip is in a temp directory, so a
 * handle that never clears is left to the OS rather than failing the test this
 * was cleaning up after (#297).
 */
async function removeClip(clip: string): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt++) {
    try {
      fs.unlinkSync(clip);
      return;
    } catch (err) {
      const { code } = err as NodeJS.ErrnoException;
      if (code === "ENOENT") return;
      if (code !== "EBUSY" && code !== "EPERM") throw err;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  }
}

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-srv-root-"));
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-srv-data-"));
  outside = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-srv-out-"));
  fs.mkdirSync(path.join(dataDir, "thumbs"), { recursive: true });

  const mediaFile = path.join(root, "a.mp4");
  fs.writeFileSync(mediaFile, "0123456789");
  const probe = await fs.promises.open(mediaFile, "r");
  fileHandleProto = Object.getPrototypeOf(probe) as fs.promises.FileHandle;
  await probe.close();
  const thumbFile = path.join(dataDir, "thumbs", "a.webp");
  fs.writeFileSync(thumbFile, "THUMBDATA");
  const outsideThumb = path.join(outside, "evil.webp");
  fs.writeFileSync(outsideThumb, "EVIL");
  const outsideMedia = path.join(outside, "evil.mp4");
  fs.writeFileSync(outsideMedia, "EVIL");
  const symlinkMedia = path.join(root, "symlink.mp4");
  // Without the privilege there is no link to serve, so the row is left out
  // and the one case needing it is skipped below (#297).
  if (CAN_SYMLINK) fs.symlinkSync(outsideMedia, symlinkMedia);

  // A real (tiny) Matroska file so the remux path actually transcodes to fMP4,
  // and a bogus one so the immediate-failure branch (0-byte output ⇒ 500) is
  // exercised. mkv is in REMUX_CONTAINERS, so both take the ffmpeg remux route.
  const remuxFile = path.join(root, "real.mkv");
  execFileSync(FFMPEG, [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc=size=32x32:rate=10:duration=0.3",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    remuxFile,
  ]);
  const brokenFile = path.join(root, "broken.mkv");
  fs.writeFileSync(brokenFile, "NOT A REAL MKV");

  // A longer mkv used as the byte source for the FIFO late-join test below
  // (more frames/keyframes so ffmpeg emits the init segment well before EOF).
  if (process.platform !== "win32") {
    fifoSrc = path.join(root, "fifo-src.mkv");
    execFileSync(FFMPEG, [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc=size=64x64:rate=30:duration=2",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-g",
      "10",
      "-pix_fmt",
      "yuv420p",
      fifoSrc,
    ]);
  }

  db = openDb(":memory:", ":memory:");
  upsertScanRoot(db, root, "h");
  mediaId = insert("a.mp4", mediaFile, thumbFile, "done");
  thumbId = mediaId;
  badThumbId = insert("b.mp4", path.join(root, "b.mp4"), outsideThumb, "done");
  outsideMediaId = insert("c.mp4", outsideMedia, null, "pending");
  if (CAN_SYMLINK)
    symlinkMediaId = insert("symlink.mp4", symlinkMedia, null, "pending");
  remuxId = insert("real.mkv", remuxFile, null, "pending");
  brokenRemuxId = insert("broken.mkv", brokenFile, null, "pending");

  // Audio rows carry no thumbnail by design (thumb_status 'done', thumb_path NULL).
  // The bytes are placeholder text, not real audio: these tests exercise routing,
  // MIME selection, and Range serving, none of which decode the payload.
  audioIds = {};
  for (const ext of ["mp3", "m4a", "aac", "flac", "ogg", "opus", "wav"]) {
    const rel = `track.${ext}`;
    const abs = path.join(root, rel);
    fs.writeFileSync(abs, "0123456789");
    audioIds[ext] = insert(rel, abs, null, "done", "audio", ext);
  }

  const core = {
    db,
    dataDir,
    root,
    thumbsDir: () => path.join(dataDir, "thumbs"),
  } as unknown as Core;
  ({ server } = await startServer((id) => (id === WS ? core : null), TOKEN));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  expect(port).toBeGreaterThan(0);
  base = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  // Guarded so a failure in beforeAll reports itself rather than being buried
  // under a TypeError from closing what was never opened.
  if (server)
    await new Promise<void>((resolve) => server.close(() => resolve()));
  db?.close();
});

describe("routing", () => {
  it("rejects requests without the media token header", async () => {
    expect((await fetch(`${base}/ws/${WS}/media/${mediaId}`)).status).toBe(401);
    expect(
      (
        await fetch(`${base}/ws/${WS}/media/${mediaId}`, {
          headers: { "X-Api-Token": "wrong-token" },
        })
      ).status,
    ).toBe(401);
  });

  it("rejects malformed URLs with 400", async () => {
    expect((await fetch(`${base}/nope`)).status).toBe(400);
    expect((await fetch(`${base}/ws/${WS}/bogus/1`)).status).toBe(400);
  });

  it.each(["..", "%2e%2e", "ab%2Fcd", "%zz", "AB12", "remote%3Abad"])(
    "answers 400 to the workspace ID %s",
    async (id) => {
      // http.request sends the path as written; fetch would normalise "..".
      // No shared agent: a kept-alive socket left in it would be reused,
      // possibly half closed, by the ProRes capacity test's requests.
      const status = await new Promise<number | undefined>((resolve, reject) =>
        http
          .get(
            {
              host: "127.0.0.1",
              port: new URL(base).port,
              path: `/ws/${id}/media/${mediaId}`,
              headers: authHeader(),
              agent: false,
            },
            (res) => {
              res.resume();
              resolve(res.statusCode);
            },
          )
          .on("error", reject),
      );
      expect(status).toBe(400);
    },
  );

  it("returns 404 for an unknown workspace id", async () => {
    expect(
      (await fetch(`${base}/ws/ffffff/media/${mediaId}`, authHeaders())).status,
    ).toBe(404);
  });

  it("returns 404 for a missing file id", async () => {
    expect(
      (await fetch(`${base}/ws/${WS}/media/99999`, authHeaders())).status,
    ).toBe(404);
  });
});

describe("thumb serving", () => {
  it("serves a thumbnail inside the data dir", async () => {
    const res = await fetch(`${base}/ws/${WS}/thumb/${thumbId}`, authHeaders());
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("THUMBDATA");
  });

  it("refuses a thumb_path that escapes the data dir (path confinement)", async () => {
    expect(
      (await fetch(`${base}/ws/${WS}/thumb/${badThumbId}`, authHeaders()))
        .status,
    ).toBe(404);
  });

  it("refuses a thumb_path in the data dir but outside the thumbnails", async () => {
    const stray = path.join(dataDir, "stray.webp");
    fs.writeFileSync(stray, "STRAY");
    const id = insert("stray.mp4", path.join(root, "stray.mp4"), stray, "done");
    expect(
      (await fetch(`${base}/ws/${WS}/thumb/${id}`, authHeaders())).status,
    ).toBe(404);
  });

  describe("of files no longer listed", () => {
    /** A thumbnailed file with `set` applied, as each case leaves the row. */
    function thumbnailed(name: string, set: string): number {
      const thumb = path.join(dataDir, "thumbs", `${name}.webp`);
      fs.writeFileSync(thumb, "THUMB");
      const id = insert(
        `${name}.mp4`,
        path.join(root, `${name}.mp4`),
        thumb,
        "done",
      );
      db.prepare(`UPDATE files SET ${set} WHERE id = ?`).run(id);
      return id;
    }

    const status = async (id: number) =>
      (await fetch(`${base}/ws/${WS}/thumb/${id}`, authHeaders())).status;

    it("refuses a file hidden by a scan exclusion", async () => {
      const id = thumbnailed("hidden", "deleted_at = 1, scan_excluded_at = 1");
      expect(await status(id)).toBe(404);
    });

    it("refuses a file removed from the library", async () => {
      const id = thumbnailed("removed", "deleted_at = 1, excluded_at = 1");
      expect(await status(id)).toBe(404);
    });

    it("still serves a missing file, which the Missing view shows", async () => {
      const id = thumbnailed("missing", "deleted_at = 1");
      expect(await status(id)).toBe(200);
    });
  });

  it("serves thumbnails with Cache-Control and an ETag", async () => {
    const res = await fetch(`${base}/ws/${WS}/thumb/${thumbId}`, authHeaders());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-cache");
    expect(res.headers.get("etag")).toMatch(/^"\d+-\d+"$/);
  });

  it("answers a matching If-None-Match with 304 (incl. weak and list forms)", async () => {
    const first = await fetch(
      `${base}/ws/${WS}/thumb/${thumbId}`,
      authHeaders(),
    );
    const etag = first.headers.get("etag")!;
    await first.arrayBuffer(); // drain

    for (const header of [etag, `W/${etag}`, `"other", ${etag}`, "*"]) {
      const res = await fetch(`${base}/ws/${WS}/thumb/${thumbId}`, {
        headers: { ...authHeader(), "If-None-Match": header },
      });
      expect(res.status, `If-None-Match: ${header}`).toBe(304);
    }

    const miss = await fetch(`${base}/ws/${WS}/thumb/${thumbId}`, {
      headers: { ...authHeader(), "If-None-Match": '"stale-etag"' },
    });
    expect(miss.status).toBe(200);
    expect(await miss.text()).toBe("THUMBDATA");
  });

  it("does not add cache headers to media responses", async () => {
    const res = await fetch(`${base}/ws/${WS}/media/${mediaId}`, authHeaders());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBeNull();
    expect(res.headers.get("etag")).toBeNull();
    await res.arrayBuffer();
  });
});

describe("media serving and Range", () => {
  it("serves the whole file with Accept-Ranges", async () => {
    const res = await fetch(`${base}/ws/${WS}/media/${mediaId}`, authHeaders());
    expect(res.status).toBe(200);
    expect(res.headers.get("accept-ranges")).toBe("bytes");
    expect(await res.text()).toBe("0123456789");
  });

  it("honours a Range request with a 206 partial response", async () => {
    const res = await fetch(`${base}/ws/${WS}/media/${mediaId}`, {
      headers: { ...authHeader(), Range: "bytes=2-5" },
    });
    expect(res.status).toBe(206);
    expect(res.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(res.headers.get("content-length")).toBe("4");
    expect(await res.text()).toBe("2345");
  });

  it("clamps an open-ended Range to the tail", async () => {
    const res = await fetch(`${base}/ws/${WS}/media/${mediaId}`, {
      headers: { ...authHeader(), Range: "bytes=7-" },
    });
    expect(res.status).toBe(206);
    expect(await res.text()).toBe("789");
  });

  it("honours a suffix Range request from the tail", async () => {
    const res = await fetch(`${base}/ws/${WS}/media/${mediaId}`, {
      headers: { ...authHeader(), Range: "bytes=-4" },
    });
    expect(res.status).toBe(206);
    expect(res.headers.get("content-range")).toBe("bytes 6-9/10");
    expect(await res.text()).toBe("6789");
  });

  it("returns 416 for an unsatisfiable Range request", async () => {
    const res = await fetch(`${base}/ws/${WS}/media/${mediaId}`, {
      headers: { ...authHeader(), Range: "bytes=99-100" },
    });
    expect(res.status).toBe(416);
    expect(res.headers.get("content-range")).toBe("bytes */10");
  });

  it("aborts the response when the read fails after Content-Length was sent", async () => {
    // A short body that ends cleanly would leave a keep-alive client waiting
    // for the missing bytes; the client must see the failure instead.
    const { Readable } = await import("node:stream");
    const spy = vi
      .spyOn(fileHandleProto, "createReadStream")
      .mockImplementation(function (this: fs.promises.FileHandle) {
        void this.close();
        const s = new Readable({ read() {} });
        s.push("01234");
        setImmediate(() => s.destroy(new Error("EIO")));
        return s as unknown as fs.ReadStream;
      });
    try {
      const res = await fetch(
        `${base}/ws/${WS}/media/${mediaId}`,
        authHeaders(),
      );
      expect(res.headers.get("content-length")).toBe("10");
      // Bounded wait: on the unfixed code the body never completes (the client
      // waits for the 5 missing bytes), so report that as an assertion, not a timeout.
      const outcome = await Promise.race([
        res.text().then(
          () => "resolved",
          () => "rejected",
        ),
        new Promise<string>((resolve) =>
          setTimeout(() => resolve("still waiting"), 1000),
        ),
      ]);
      expect(outcome).toBe("rejected");
    } finally {
      spy.mockRestore();
    }
  });

  it("aborts the response when the file shrinks mid-read (clean end, short body)", async () => {
    const { Readable } = await import("node:stream");
    const spy = vi
      .spyOn(fileHandleProto, "createReadStream")
      .mockImplementation(function (this: fs.promises.FileHandle) {
        void this.close();
        const s = new Readable({ read() {} });
        s.push("01234");
        s.push(null);
        return s as unknown as fs.ReadStream;
      });
    try {
      // The abort may surface as a rejected fetch (headers never arrive) or as a
      // failed body read; either way the client must not see a clean 10-byte body.
      const outcome = await Promise.race([
        fetch(`${base}/ws/${WS}/media/${mediaId}`, authHeaders())
          .then((r) => r.text())
          .then(
            () => "resolved",
            () => "rejected",
          ),
        new Promise<string>((resolve) =>
          setTimeout(() => resolve("still waiting"), 1000),
        ),
      ]);
      expect(outcome).toBe("rejected");
    } finally {
      spy.mockRestore();
    }
  });

  it("aborts a ranged (206) response when the read fails after Content-Length was sent", async () => {
    const { Readable } = await import("node:stream");
    const spy = vi
      .spyOn(fileHandleProto, "createReadStream")
      .mockImplementation(function (this: fs.promises.FileHandle) {
        void this.close();
        const s = new Readable({ read() {} });
        s.push("01234");
        setImmediate(() => s.destroy(new Error("EIO")));
        return s as unknown as fs.ReadStream;
      });
    try {
      const res = await fetch(`${base}/ws/${WS}/media/${mediaId}`, {
        headers: { ...authHeader(), Range: "bytes=0-9" },
      });
      expect(res.status).toBe(206);
      expect(res.headers.get("content-length")).toBe("10");
      const outcome = await Promise.race([
        res.text().then(
          () => "resolved",
          () => "rejected",
        ),
        new Promise<string>((resolve) =>
          setTimeout(() => resolve("still waiting"), 1000),
        ),
      ]);
      expect(outcome).toBe("rejected");
    } finally {
      spy.mockRestore();
    }
  });

  it("refuses an abs_path outside the scan root with 403 (path confinement)", async () => {
    expect(
      (await fetch(`${base}/ws/${WS}/media/${outsideMediaId}`, authHeaders()))
        .status,
    ).toBe(403);
  });

  it.skipIf(!CAN_SYMLINK)(
    "refuses a symlink under the root that points outside with 403",
    async () => {
      expect(
        (await fetch(`${base}/ws/${WS}/media/${symlinkMediaId}`, authHeaders()))
          .status,
      ).toBe(403);
    },
  );

  // The file opened must be the file checked. A folder on the way turned into
  // a link after the check would otherwise have the open land outside (a
  // directory link, so no symlink privilege is needed; see linkDirSync).
  it("refuses a file whose folder became a link between the check and the open", async () => {
    const folder = path.join(root, "swap");
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, "clip.mp4"), "INSIDE");
    const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-srv-out-"));
    fs.writeFileSync(path.join(elsewhere, "clip.mp4"), "EVIL");
    const id = insert(
      "swap/clip.mp4",
      path.join(folder, "clip.mp4"),
      null,
      "done",
    );
    const url = `${base}/ws/${WS}/media/${id}`;
    const before = await fetch(url, authHeaders());
    expect(await before.text()).toBe("INSIDE");

    const open = fs.promises.open;
    const spy = vi
      .spyOn(fs.promises, "open")
      .mockImplementation((file, ...rest) => {
        if (String(file).endsWith(path.join("swap", "clip.mp4"))) {
          fs.renameSync(folder, `${folder}-old`);
          linkDirSync(elsewhere, folder);
        }
        return open(file, ...rest);
      });
    try {
      const res = await fetch(url, authHeaders());
      expect(spy).toHaveBeenCalled();
      expect(await res.text()).not.toContain("EVIL");
      expect(res.status).toBe(404);
    } finally {
      spy.mockRestore();
      fs.rmSync(elsewhere, { recursive: true, force: true });
    }
  });

  // A synchronous realpath on a root on a network share would block the main
  // process on every thumbnail, media and frame request (#275).
  it("checks the paths without a synchronous realpath", async () => {
    const native = vi.spyOn(fs.realpathSync, "native");
    const sync = vi.spyOn(fs, "realpathSync");
    try {
      const statuses = [];
      for (const url of [
        `${base}/ws/${WS}/thumb/${thumbId}`,
        `${base}/ws/${WS}/media/${mediaId}`,
        `${base}/ws/${WS}/media/${outsideMediaId}`,
      ]) {
        const res = await fetch(url, authHeaders());
        await res.arrayBuffer();
        statuses.push(res.status);
      }
      expect(statuses).toEqual([200, 200, 403]);
      expect(sync).not.toHaveBeenCalled();
      expect(native).not.toHaveBeenCalled();
    } finally {
      sync.mockRestore();
      native.mockRestore();
    }
  });
});

describe("audio serving", () => {
  // Audio must fall through to serveFile() — outside both REMUX_CONTAINERS and
  // TRANSCODE_IMAGES — so it inherits the existing Range implementation verbatim.
  // That inheritance is what makes seeking work with no new serving code.
  const EXPECTED_MIME: Record<string, string> = {
    mp3: "audio/mpeg",
    m4a: "audio/mp4",
    aac: "audio/aac",
    flac: "audio/flac",
    ogg: "audio/ogg",
    // Opus is effectively always Ogg-contained.
    opus: "audio/ogg",
    wav: "audio/wav",
  };

  it("serves every supported audio extension with its own MIME type", async () => {
    for (const [ext, mime] of Object.entries(EXPECTED_MIME)) {
      const res = await fetch(
        `${base}/ws/${WS}/media/${audioIds[ext]}`,
        authHeaders(),
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe(mime);
      // Never the octet-stream fallback, which would leave the browser guessing.
      expect(res.headers.get("content-type")).not.toBe(
        "application/octet-stream",
      );
      expect(await res.text()).toBe("0123456789");
    }
  });

  it("honours a Range request on audio with a 206 and a correct Content-Range", async () => {
    const res = await fetch(`${base}/ws/${WS}/media/${audioIds.mp3}`, {
      headers: { ...authHeader(), Range: "bytes=3-6" },
    });
    expect(res.status).toBe(206);
    expect(res.headers.get("content-range")).toBe("bytes 3-6/10");
    expect(res.headers.get("accept-ranges")).toBe("bytes");
    expect(await res.text()).toBe("3456");
  });

  it("returns 416 for an unsatisfiable audio Range request", async () => {
    const res = await fetch(`${base}/ws/${WS}/media/${audioIds.flac}`, {
      headers: { ...authHeader(), Range: "bytes=99-100" },
    });
    expect(res.status).toBe(416);
    expect(res.headers.get("content-range")).toBe("bytes */10");
  });
});

describe("frame serving (ffmpeg path)", () => {
  async function expectJpeg(res: Response) {
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    const buf = Buffer.from(await res.arrayBuffer());
    // JPEG SOI marker, so we know real image bytes came back.
    expect(buf.length).toBeGreaterThan(2);
    expect(buf[0]).toBe(0xff);
    expect(buf[1]).toBe(0xd8);
  }

  it("serves a frame with an allowed quality preset", async () => {
    await expectJpeg(
      await fetch(
        `${base}/ws/${WS}/frame/${remuxId}?t=0&q=high`,
        authHeaders(),
      ),
    );
  });

  it("falls back to the default quality for an unknown ?q value", async () => {
    await expectJpeg(
      await fetch(
        `${base}/ws/${WS}/frame/${remuxId}?t=0&q=9999`,
        authHeaders(),
      ),
    );
    // Prototype members must not pass the allowlist (own-property check).
    await expectJpeg(
      await fetch(
        `${base}/ws/${WS}/frame/${remuxId}?t=0&q=toString`,
        authHeaders(),
      ),
    );
    await expectJpeg(
      await fetch(`${base}/ws/${WS}/frame/${remuxId}`, authHeaders()),
    );
  });
});

describe("waveform serving (ffmpeg path)", () => {
  let toneId: number;
  beforeAll(() => {
    const tone = path.join(root, "tone.wav");
    execFileSync(FFMPEG, [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=1",
      tone,
    ]);
    toneId = insert("tone.wav", tone, null, "done", "audio", "wav");
  });

  it("serves a PNG waveform for an audio file", async () => {
    const res = await fetch(
      `${base}/ws/${WS}/waveform/${toneId}`,
      authHeaders(),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    const buf = Buffer.from(await res.arrayBuffer());
    expect([...buf.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it("refuses a waveform for a video", async () => {
    const res = await fetch(
      `${base}/ws/${WS}/waveform/${remuxId}`,
      authHeaders(),
    );
    expect(res.status).toBe(404);
  });

  it("refuses a waveform without the token", async () => {
    const res = await fetch(`${base}/ws/${WS}/waveform/${toneId}`);
    expect(res.status).toBe(401);
  });
});

describe("still image transcoding (ffmpeg path)", () => {
  it("serves the whole grid of a tiled HEIF as a JPEG", async () => {
    const heic = path.join(root, "grid.heic");
    fs.copyFileSync(
      fileURLToPath(new URL("./fixtures/grid-1024x512.heic", import.meta.url)),
      heic,
    );
    const id = insert("grid.heic", heic, null, "done", "image", "heic");
    const res = await fetch(`${base}/ws/${WS}/media/${id}`, authHeaders());
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    const size = execFileSync(
      FFPROBE,
      [
        "-v",
        "error",
        "-show_entries",
        "stream=width,height",
        "-of",
        "csv=p=0",
        "pipe:0",
      ],
      { input: Buffer.from(await res.arrayBuffer()), encoding: "utf8" },
    );
    // One 512x512 tile would come out square.
    expect(size.trim()).toBe("1024,512");
  });
});

describe("a playlist manifest saved as a media file", () => {
  // Each row is a manifest in the scan root naming a clip outside it. FFmpeg
  // must fail on it rather than serve the clip.
  let manifestUrl: string;
  beforeAll(() => {
    const clip = path.join(outside, "named.mp4");
    execFileSync(FFMPEG, [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc=size=32x32:rate=10:duration=0.3",
      "-f",
      "lavfi",
      "-i",
      "sine=duration=0.3",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      clip,
    ]);
    manifestUrl = path.relative(root, clip).split(path.sep).join("/");
  });

  function manifestRow(name: string, kind: string, ext: string): number {
    const abs = path.join(root, name);
    fs.writeFileSync(abs, dashManifest(manifestUrl));
    return insert(name, abs, null, "pending", kind, ext);
  }

  it("is read as the clip it names when FFmpeg chooses the format", () => {
    // So the 500s below come from the restriction, not from a manifest
    // FFmpeg would ignore anyway.
    const abs = path.join(root, "manifest-probe.mp4");
    fs.writeFileSync(abs, dashManifest(manifestUrl));
    const out = execFileSync(
      FFPROBE,
      [
        "-v",
        "error",
        "-show_entries",
        "stream=codec_type",
        "-of",
        "csv=p=0",
        abs,
      ],
      { encoding: "utf8" },
    );
    expect(probeLines(out)).toContain("video");
  });

  it("serves no frame of the clip it names", async () => {
    const id = manifestRow("manifest-frame.mkv", "video", "mkv");
    const res = await fetch(`${base}/ws/${WS}/frame/${id}?t=0`, authHeaders());
    expect(res.status).toBe(500);
  });

  it("does not remux the clip it names", async () => {
    const id = manifestRow("manifest-remux.mkv", "video", "mkv");
    const res = await fetch(`${base}/ws/${WS}/media/${id}`, authHeaders());
    expect(res.status).toBe(500);
  });

  it("draws no waveform of the clip it names", async () => {
    const id = manifestRow("manifest.wav", "audio", "wav");
    const res = await fetch(`${base}/ws/${WS}/waveform/${id}`, authHeaders());
    expect(res.status).toBe(500);
  });

  it("transcodes no picture of the clip it names", async () => {
    const id = manifestRow("manifest.heic", "image", "heic");
    const res = await fetch(`${base}/ws/${WS}/media/${id}`, authHeaders());
    expect(res.status).toBe(500);
  });
});

describe("MKV audio track selection", () => {
  const fixtures = [
    { first: "96x64", second: "128x72", expectedWidth: 96 },
    { first: "1920x1080", second: "3840x2160", expectedWidth: 3840 },
  ];
  it.each(fixtures)("keeps picture for $first / $second", async (fixture) => {
    const { first, second, expectedWidth } = fixture;
    const name = `alternate-language-${second}.mkv`;
    const clip = path.join(root, name);
    execFileSync(FFMPEG, [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      `color=red:size=${first}:rate=12:duration=1`,
      "-f",
      "lavfi",
      "-i",
      `color=blue:size=${second}:rate=12:duration=1`,
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:sample_rate=44100:duration=1",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=880:sample_rate=48000:duration=1",
      "-map",
      "0:v",
      "-map",
      "1:v",
      "-map",
      "2:a",
      "-map",
      "3:a",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-threads:v",
      "2",
      "-c:a:0",
      "aac",
      "-c:a:1",
      "ac3",
      "-ac:a:1",
      "2",
      "-disposition:v:0",
      "default",
      "-disposition:v:1",
      "0",
      "-disposition:a:0",
      "0",
      "-disposition:a:1",
      "0",
      clip,
    ]);
    const original = fs.readFileSync(clip);
    const metadata = await extractMeta(clip, "video");
    const id = insert(name, clip, null, "done", "video", "mkv");
    db.prepare("UPDATE files SET codec = ?, meta = ? WHERE id = ?").run(
      metadata.codec,
      JSON.stringify(metadata.raw),
      id,
    );
    const url = `${base}/ws/${WS}/media/${id}`;
    const preview = async (search: string) => {
      const result = await fetch(url + search, authHeaders());
      expect(result.status).toBe(200);
      return Buffer.from(await result.arrayBuffer());
    };
    const streams = (input: Buffer) =>
      JSON.parse(
        execFileSync(
          FFPROBE,
          [
            "-v",
            "error",
            "-show_entries",
            "stream=codec_name,width,sample_rate",
            "-of",
            "json",
            "pipe:0",
          ],
          { input, encoding: "utf8" },
        ),
      ) as {
        streams: {
          codec_name: string;
          width?: number;
          sample_rate?: string;
        }[];
      };
    const audioPacketHashes = (input: Buffer) => {
      const { packets } = JSON.parse(
        execFileSync(
          FFPROBE,
          [
            "-v",
            "error",
            "-select_streams",
            "a:0",
            "-show_packets",
            "-show_data_hash",
            "sha256",
            "-show_entries",
            "packet=data_hash",
            "-of",
            "json",
            "pipe:0",
          ],
          { input, encoding: "utf8" },
        ),
      ) as { packets: { data_hash: string }[] };
      // ffprobe 9 also reports the container's side data on a packet (the
      // AAC priming samples to skip); this compares the encoded payloads.
      return packets.map(({ data_hash }) => data_hash);
    };
    const [automatic, aac, dolby] = await Promise.all([
      preview(""),
      preview("?audioTrack=0"),
      preview("?audioTrack=1"),
    ]);
    expect(streams(automatic).streams).toEqual([
      { codec_name: "h264", width: expectedWidth },
      { codec_name: "aac", sample_rate: "48000" },
    ]);
    expect(streams(aac).streams).toEqual([
      { codec_name: "h264", width: expectedWidth },
      { codec_name: "aac", sample_rate: "44100" },
    ]);
    expect(streams(dolby).streams).toEqual(streams(automatic).streams);
    const sourceHashes = audioPacketHashes(original);
    expect(sourceHashes.length).toBeGreaterThan(0);
    expect(audioPacketHashes(aac)).toEqual(sourceHashes);
    expect((await fetch(url + "?audioTrack=2", authHeaders())).status).toBe(
      400,
    );
    expect(fs.readFileSync(clip).equals(original)).toBe(true);
  });
});

describe("unindexed ProRes playback", () => {
  it("serves an H.264 preview before the scan writes the codec", async () => {
    const clip = path.join(root, "unindexed.mov");
    execFileSync(FFMPEG, [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=96x64:rate=12:duration=1",
      "-c:v",
      "prores_ks",
      "-profile:v",
      "standard",
      "-pix_fmt",
      "yuv422p10le",
      clip,
    ]);
    const id = insert("unindexed.mov", clip, null, "pending", "video", "mov");
    const url = `${base}/ws/${WS}/media/${id}`;
    const head = await fetch(url, { ...authHeaders(), method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers.get("content-type")).toBe("video/mp4");
    const preview = await fetch(url, authHeaders());
    expect(preview.status).toBe(200);
    expect(preview.headers.get("content-type")).toBe("video/mp4");
    const output = Buffer.from(await preview.arrayBuffer());
    const streams = JSON.parse(
      execFileSync(
        FFPROBE,
        [
          "-v",
          "error",
          "-show_entries",
          "stream=codec_name",
          "-of",
          "json",
          "pipe:0",
        ],
        { input: output, encoding: "utf8" },
      ),
    ) as { streams: unknown };
    expect(streams.streams).toEqual([{ codec_name: "h264" }]);
    expect(db.prepare("SELECT codec FROM files WHERE id = ?").get(id)).toEqual({
      codec: null,
    });
  });
});

describe("ProRes preview capacity", () => {
  it("keeps paused previews when idle and reclaims a slot for a waiting preview", async () => {
    const clip = path.join(root, "preview-capacity.mov");
    execFileSync(FFMPEG, [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=640x360:rate=24:duration=25",
      "-c:v",
      "prores_ks",
      "-threads",
      "2",
      "-profile:v",
      "standard",
      "-pix_fmt",
      "yuv422p10le",
      clip,
    ]);
    const id = insert(
      "preview-capacity.mov",
      clip,
      null,
      "done",
      "video",
      "mov",
    );
    db.prepare("UPDATE files SET codec = 'prores' WHERE id = ?").run(id);
    const route = `/ws/${WS}/media/${id}`;
    const responses = new Map<string, http.ServerResponse>();
    const stalledWrites = new Set<string>();
    const observe = (req: http.IncomingMessage, res: http.ServerResponse) => {
      const url = new URL(req.url ?? "/", base);
      if (url.pathname !== route) return;
      const t = url.searchParams.get("t") ?? "";
      responses.set(t, res);
      if (t === "24") return;
      // Report every write as backed up, as a socket that stopped draining
      // would. The kernel's socket buffers can otherwise take the whole small
      // preview (several MB on Linux) before the server sees backpressure.
      const write = res.write.bind(res) as (...args: unknown[]) => boolean;
      res.write = ((...args: unknown[]) => {
        write(...args);
        stalledWrites.add(t);
        return false;
      }) as typeof res.write;
    };
    const stalled: http.ClientRequest[] = [];
    server.on("request", observe);
    vi.useFakeTimers({
      toFake: ["performance", "setInterval", "clearInterval"],
    });
    try {
      for (const t of [0, 1]) {
        const request = http.get(`${base}${route}?t=${t}`, {
          headers: authHeader(),
        });
        request.on("error", () => undefined);
        request.on("response", (response) => {
          response.on("error", () => undefined);
          response.pause();
        });
        stalled.push(request);
      }
      await expect.poll(() => stalledWrites.size, { timeout: 6_000 }).toBe(2);
      vi.advanceTimersByTime(130_000);
      expect([...responses.values()].some((res) => res.destroyed)).toBe(false);

      const queued = fetch(`${base}${route}?t=24`, authHeaders());
      const reclaimed = () =>
        [responses.get("0"), responses.get("1")].filter((res) => res?.destroyed)
          .length;
      // The request probes the clip before it queues for a slot, so keep the
      // watchdog ticking until it reclaims one, then let the new preview run
      // in real time.
      await expect
        .poll(
          () => {
            vi.advanceTimersByTime(5_000);
            return reclaimed();
          },
          { timeout: 10_000 },
        )
        .toBe(1);
      const response = await queued;
      expect(response.status).toBe(200);
      expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0);
      expect(reclaimed()).toBe(1);
    } finally {
      vi.useRealTimers();
      server.off("request", observe);
      for (const request of stalled) request.destroy();
      await removeClip(clip);
    }
  }, 15_000);
});

describe("copy remux readers that stop reading", () => {
  let clip: string;
  let route: string;

  beforeAll(() => {
    clip = path.join(root, "remux-capacity.mkv");
    execFileSync(FFMPEG, [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=640x360:rate=24:duration=25",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-g",
      "24",
      clip,
    ]);
    const id = insert(
      "remux-capacity.mkv",
      clip,
      null,
      "pending",
      "video",
      "mkv",
    );
    route = `/ws/${WS}/media/${id}`;
  });

  afterAll(() => removeClip(clip));

  // Report every write to the chosen responses as backed up, as a socket that
  // stopped draining would; the kernel's socket buffers could otherwise take
  // the whole stream before the server sees backpressure.
  function stallResponses(stall: (t: string, nth: number) => boolean) {
    const responses: http.ServerResponse[] = [];
    const stalledWrites = new Set<http.ServerResponse>();
    let nth = 0;
    const observe = (req: http.IncomingMessage, res: http.ServerResponse) => {
      const url = new URL(req.url ?? "/", base);
      if (url.pathname !== route) return;
      if (!stall(url.searchParams.get("t") ?? "", nth++)) return;
      responses.push(res);
      const write = res.write.bind(res) as (...args: unknown[]) => boolean;
      res.write = ((...args: unknown[]) => {
        write(...args);
        stalledWrites.add(res);
        return false;
      }) as typeof res.write;
    };
    server.on("request", observe);
    return {
      responses,
      stalledWrites,
      stop: () => server.off("request", observe),
    };
  }

  function openStalled(t: number): http.ClientRequest {
    const request = http.get(`${base}${route}?t=${t}`, {
      headers: authHeader(),
    });
    request.on("error", () => undefined);
    request.on("response", (response) => {
      response.on("error", () => undefined);
      response.pause();
    });
    return request;
  }

  it("keeps paused remuxes when idle and reclaims a slot for a waiting request", async () => {
    const watch = stallResponses((t) => t !== "24");
    const stalled: http.ClientRequest[] = [];
    vi.useFakeTimers({
      toFake: ["performance", "setInterval", "clearInterval"],
    });
    try {
      // Every remux slot (REMUX_MAX_CONCURRENT) is held by a reader that has
      // stopped reading.
      for (let t = 0; t < 8; t++) stalled.push(openStalled(t));
      await expect
        .poll(() => watch.stalledWrites.size, { timeout: 6_000 })
        .toBe(8);
      vi.advanceTimersByTime(130_000);
      expect(watch.responses.some((res) => res.destroyed)).toBe(false);

      const queued = fetch(`${base}${route}?t=24`, authHeaders());
      const reclaimed = () =>
        watch.responses.filter((res) => res.destroyed).length;
      await expect
        .poll(
          () => {
            vi.advanceTimersByTime(5_000);
            return reclaimed();
          },
          { timeout: 10_000 },
        )
        .toBe(1);
      const response = await queued;
      expect(response.status).toBe(200);
      expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0);
      expect(reclaimed()).toBe(1);
    } finally {
      vi.useRealTimers();
      watch.stop();
      for (const request of stalled) request.destroy();
    }
  }, 20_000);

  it("detaches a stalled reader so the other readers of its remux keep receiving", async () => {
    // Only the first request of the shared session stops reading.
    const watch = stallResponses((_t, nth) => nth === 0);
    let stalled: http.ClientRequest | undefined;
    vi.useFakeTimers({
      toFake: ["performance", "setInterval", "clearInterval"],
    });
    try {
      stalled = openStalled(10);
      await expect
        .poll(() => watch.stalledWrites.size, { timeout: 6_000 })
        .toBe(1);
      const response = await fetch(`${base}${route}?t=10`, authHeaders());
      expect(response.status).toBe(200);
      const body = response.arrayBuffer();
      await expect
        .poll(
          () => {
            vi.advanceTimersByTime(5_000);
            return watch.responses[0].destroyed;
          },
          { timeout: 10_000 },
        )
        .toBe(true);
      const bytes = Buffer.from(await body);
      expect(bytes.subarray(4, 8).toString("latin1")).toBe("ftyp");
      const packets = execFileSync(
        FFPROBE,
        [
          "-v",
          "error",
          "-select_streams",
          "v:0",
          "-count_packets",
          "-show_entries",
          "stream=nb_read_packets",
          "-of",
          "csv=p=0",
          "pipe:0",
        ],
        { input: bytes, encoding: "utf8" },
      );
      // The remux runs to the end of the clip from the 10 s seek.
      expect(Number(packets.trim())).toBeGreaterThanOrEqual(15 * 24);
    } finally {
      vi.useRealTimers();
      watch.stop();
      stalled?.destroy();
    }
  }, 20_000);
});

describe("media remux (ffmpeg path)", () => {
  it.each([
    { container: "mp4", codec: "eac3", indexed: true },
    { container: "m4v", codec: "ac3", indexed: true },
    { container: "mov", codec: "eac3", indexed: false },
  ])(
    "converts default $codec in $container and preserves Range for default AAC",
    async ({ container, codec, indexed }) => {
      const clip = path.join(root, `dolby-default.${container}`);
      const aac = path.join(root, `aac-default.${container}`);
      const outputFormat = container === "mov" ? "mov" : "mp4";
      execFileSync(FFMPEG, [
        "-v",
        "error",
        "-nostdin",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=96x64:rate=12:duration=2",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:sample_rate=48000:duration=2",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=660:sample_rate=48000:duration=2",
        "-map",
        "0:v",
        "-map",
        "1:a",
        "-map",
        "2:a",
        "-c:v",
        "libx264",
        "-g",
        "6",
        "-c:a:0",
        "aac",
        "-c:a:1",
        codec,
        "-ac:a:1",
        "6",
        "-disposition:a:0",
        "0",
        "-disposition:a:1",
        "default",
        "-f",
        outputFormat,
        clip,
      ]);
      execFileSync(FFMPEG, [
        "-v",
        "error",
        "-nostdin",
        "-i",
        clip,
        "-map",
        "0",
        "-c",
        "copy",
        "-disposition:a:0",
        "default",
        "-disposition:a:1",
        "0",
        "-f",
        outputFormat,
        aac,
      ]);
      const original = fs.readFileSync(clip);
      async function route(file: string) {
        const id = insert(
          path.basename(file),
          file,
          null,
          "done",
          "video",
          container,
        );
        if (indexed) {
          const metadata = await extractMeta(file, "video");
          db.prepare("UPDATE files SET codec = ?, meta = ? WHERE id = ?").run(
            metadata.codec,
            JSON.stringify(metadata.raw),
            id,
          );
        }
        return `${base}/ws/${WS}/media/${id}`;
      }
      const url = await route(clip);
      const head = await fetch(url, { ...authHeaders(), method: "HEAD" });
      expect(head.headers.get("Content-Type")).toBe("video/mp4");
      for (const seek of ["", "?t=0.5"]) {
        const response = await fetch(`${url}${seek}`, authHeaders());
        expect(response.status).toBe(200);
        const streams = execFileSync(
          FFPROBE,
          [
            "-v",
            "error",
            "-show_entries",
            "stream=codec_name,channels",
            "-of",
            "compact=p=0:nk=1",
            "pipe:0",
          ],
          {
            input: Buffer.from(await response.arrayBuffer()),
            encoding: "utf8",
          },
        );
        expect(probeLines(streams)).toEqual(["h264", "aac|6"]);
      }
      expect(fs.readFileSync(clip)).toEqual(original);

      const range = await fetch(await route(aac), {
        headers: { ...authHeaders().headers, Range: "bytes=0-15" },
      });
      expect(range.status).toBe(206);
      expect(Buffer.from(await range.arrayBuffer())).toEqual(
        fs.readFileSync(aac).subarray(0, 16),
      );
    },
  );

  it.each(["ac3", "eac3"])(
    "copies the HEVC picture and converts Dolby Digital %s surround audio to AAC",
    async (codec) => {
      const name = `dolby-${codec}.mkv`;
      const clip = path.join(root, name);
      execFileSync(FFMPEG, [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=96x64:rate=12:duration=1",
        "-f",
        "lavfi",
        "-i",
        "anullsrc=channel_layout=5.1:sample_rate=48000:duration=1",
        "-c:v",
        "libx265",
        "-pix_fmt",
        "yuv420p10le",
        "-preset",
        "ultrafast",
        "-x265-params",
        // With ffmpeg 9, -color_trc no longer tags this stream, so x265 is
        // told the transfer directly.
        "pools=none:frame-threads=1:log-level=error:transfer=bt709",
        "-c:a",
        codec,
        clip,
      ]);
      const original = fs.readFileSync(clip);
      const metadata = await extractMeta(clip, "video");
      const id = insert(name, clip, null, "done", "video", "mkv");
      const updateMeta = db.prepare(
        "UPDATE files SET codec = ?, meta = ? WHERE id = ?",
      );
      updateMeta.run(metadata.codec, JSON.stringify(metadata.raw), id);
      const url = `${base}/ws/${WS}/media/${id}`;

      const videoPackets = (input: Buffer) => {
        const packets = JSON.parse(
          execFileSync(
            FFPROBE,
            [
              "-v",
              "error",
              "-select_streams",
              "v:0",
              "-show_packets",
              "-show_data_hash",
              "md5",
              "-show_entries",
              "packet=pts_time,data_hash",
              "-of",
              "json",
              "pipe:0",
            ],
            { input, encoding: "utf8" },
          ),
        ) as { packets: { pts_time: string; data_hash: string }[] };
        return packets.packets;
      };
      const originalTimestamps = new Map(
        videoPackets(original).map((packet) => [
          packet.data_hash,
          Number(packet.pts_time),
        ]),
      );

      for (const search of ["", "?t=0.5"]) {
        const response = await fetch(url + search, authHeaders());
        expect(response.status).toBe(200);
        const bytes = Buffer.from(await response.arrayBuffer());
        const result = JSON.parse(
          execFileSync(
            FFPROBE,
            [
              "-v",
              "error",
              "-show_entries",
              "stream=codec_name,pix_fmt,color_transfer,channels",
              "-of",
              "json",
              "pipe:0",
            ],
            {
              input: bytes,
              encoding: "utf8",
            },
          ),
        ) as { streams: unknown };
        expect(result.streams).toEqual([
          {
            codec_name: "hevc",
            pix_fmt: "yuv420p10le",
            color_transfer: "bt709",
          },
          { codec_name: "aac", channels: 6 },
        ]);
        if (search) {
          const firstPacket = videoPackets(bytes)[0];
          const originalTime = originalTimestamps.get(firstPacket.data_hash);
          expect(originalTime).toBeDefined();
          // The preroll picture keeps its offset relative to the seek target,
          // instead of starting at zero while the audio is already at 0.5 s.
          expect(originalTime! - Number(firstPacket.pts_time)).toBeCloseTo(
            0.5,
            1,
          );
        }
        // A subsequent seek still works if scan metadata is not ready.
        updateMeta.run(null, null, id);
      }
      expect(fs.readFileSync(clip)).toEqual(original);
    },
  );

  it("remuxes an mkv to fragmented MP4 with a 200", async () => {
    const res = await fetch(`${base}/ws/${WS}/media/${remuxId}`, authHeaders());
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("video/mp4");
    const buf = Buffer.from(await res.arrayBuffer());
    // A valid fMP4 stream starts with an `ftyp` box; assert the magic so we know
    // real bytes were streamed (not an empty 200).
    expect(buf.length).toBeGreaterThan(0);
    expect(buf.subarray(4, 8).toString("latin1")).toBe("ftyp");
  });

  it("returns 500 when ffmpeg fails immediately (no output) instead of an empty 200", async () => {
    const res = await fetch(
      `${base}/ws/${WS}/media/${brokenRemuxId}`,
      authHeaders(),
    );
    expect(res.status).toBe(500);
  });

  it("deduplicates concurrent remux requests for the same file", async () => {
    const [a, b] = await Promise.all([
      fetch(`${base}/ws/${WS}/media/${remuxId}`, authHeaders()),
      fetch(`${base}/ws/${WS}/media/${remuxId}`, authHeaders()),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    for (const res of [a, b]) {
      const buf = Buffer.from(await res.arrayBuffer());
      expect(buf.length).toBeGreaterThan(0);
      expect(buf.subarray(4, 8).toString("latin1")).toBe("ftyp");
    }
  });

  // Streamed GET that resolves `first` on the first body chunk and `done` with
  // the full body — fetch() cannot observe mid-stream progress like this.
  function getStreaming(pathname: string, pauseMs = 0) {
    const chunks: Buffer[] = [];
    let resolveFirst!: () => void;
    const first = new Promise<void>((r) => (resolveFirst = r));
    const done = new Promise<{ status: number; body: Buffer }>(
      (resolve, reject) => {
        const req = http.get(
          `${base}${pathname}`,
          { headers: authHeader() },
          (res) => {
            if (pauseMs) {
              res.pause();
              setTimeout(() => res.resume(), pauseMs);
            }
            res.on("data", (c: Buffer) => {
              chunks.push(c);
              resolveFirst();
            });
            res.on("end", () =>
              resolve({
                status: res.statusCode ?? 0,
                body: Buffer.concat(chunks),
              }),
            );
          },
        );
        req.on("error", reject);
      },
    );
    return { first, done };
  }

  it("completes a copy remux after the client pauses beyond the old deadline", async () => {
    const name = "backpressure.mkv";
    const clip = path.join(root, name);
    execFileSync(FFMPEG, [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=640x360:rate=24:duration=90",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-crf",
      "13",
      "-g",
      "24",
      clip,
    ]);
    const id = insert(name, clip, null, "pending", "video", "mkv");
    wallClockLimit.ms = 1_000;
    try {
      const { status, body } = await getStreaming(
        `/ws/${WS}/media/${id}`,
        1_500,
      ).done;
      expect(status).toBe(200);
      const packets = execFileSync(
        FFPROBE,
        [
          "-v",
          "error",
          "-select_streams",
          "v:0",
          "-count_packets",
          "-show_entries",
          "stream=nb_read_packets",
          "-of",
          "csv=p=0",
          "pipe:0",
        ],
        { input: body, encoding: "utf8" },
      );
      expect(Number(packets.trim())).toBe(90 * 24);
    } finally {
      wallClockLimit.ms = 0;
      await removeClip(clip);
    }
  }, 15_000);

  it.skipIf(process.platform === "win32")(
    "replays the fMP4 init segment to a client joining an in-flight session",
    async () => {
      // Feed the mkv through a FIFO so the remux session deterministically
      // stays open while a second client joins mid-stream. Without the history
      // replay the late joiner would never see the ftyp/moov init segment.
      const mkvBytes = fs.readFileSync(fifoSrc);
      const fifoPath = path.join(root, "fifo.mkv");
      execFileSync("mkfifo", [fifoPath]);
      const fifoId = insert("fifo.mkv", fifoPath, null, "pending");

      const writer = fs.createWriteStream(fifoPath);
      const a = getStreaming(`/ws/${WS}/media/${fifoId}`);
      // Everything except the tail: enough for ffmpeg to probe the input and
      // emit the init segment, while EOF (= session end) is still held back.
      writer.write(mkvBytes.subarray(0, mkvBytes.length - 4096));
      await a.first;

      const b = getStreaming(`/ws/${WS}/media/${fifoId}`);
      // The only bytes B can receive here are the replayed history.
      await b.first;

      writer.end(mkvBytes.subarray(mkvBytes.length - 4096));
      const [ra, rb] = await Promise.all([a.done, b.done]);
      expect(ra.status).toBe(200);
      expect(rb.status).toBe(200);
      expect(ra.body.subarray(4, 8).toString("latin1")).toBe("ftyp");
      // The late joiner must end up with the byte-identical stream.
      expect(rb.body.equals(ra.body)).toBe(true);
    },
    15_000,
  );
});

describe("ProRes previews", () => {
  it.each([
    ["PQ", "smpte2084", "bt2020", "bt2020nc"],
    ["HLG", "arib-std-b67", "bt2020", "bt2020nc"],
    ["SDR", "bt709", "bt709", "bt709"],
    ["wide-gamut SDR", "bt2020-10", "bt2020", "bt2020nc"],
    ["untagged", "unknown", "unknown", "unknown"],
  ])(
    "serves %s footage with the appropriate color tags",
    async (name, transfer, primaries, matrix) => {
      const filename = `preview-${name}.mov`;
      const clip = path.join(root, filename);
      execFileSync(FFMPEG, [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=96x64:rate=12:duration=1",
        // ffmpeg 9 no longer tags the stream from -color_trc and friends.
        ...(transfer === "unknown"
          ? []
          : [
              "-vf",
              `setparams=color_trc=${transfer}:color_primaries=${primaries}:colorspace=${matrix}`,
            ]),
        "-c:v",
        "prores_ks",
        "-profile:v",
        "standard",
        "-pix_fmt",
        "yuv422p10le",
        "-movflags",
        "+write_colr",
        clip,
      ]);
      const original = fs.readFileSync(clip);
      const meta = await extractMeta(clip, "video");
      expect(meta.codec).toBe("prores");
      const id = insert(filename, clip, null, "done", "video", "mov");
      db.prepare("UPDATE files SET codec = ?, meta = ? WHERE id = ?").run(
        meta.codec,
        JSON.stringify(meta.raw),
        id,
      );

      const res = await fetch(
        `${base}/ws/${WS}/media/${id}?t=0.25`,
        authHeaders(),
      );
      expect(res.status).toBe(200);
      const bytes = Buffer.from(await res.arrayBuffer());
      const { streams } = JSON.parse(
        execFileSync(
          FFPROBE,
          [
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_streams",
            "-of",
            "json",
            "pipe:0",
          ],
          { input: bytes, encoding: "utf8" },
        ),
      ) as {
        streams: {
          codec_name: string;
          color_transfer?: string;
          color_primaries?: string;
          color_space?: string;
        }[];
      };
      expect(streams[0].codec_name).toBe("h264");
      // The bundled ffmpeg has zscale and tonemap, so HDR must take that path.
      expect(await supportsToneMapping()).toBe(true);
      const toneMapped = name === "PQ" || name === "HLG";
      expect(streams[0].color_transfer ?? "unknown").toBe(
        toneMapped ? "bt709" : transfer,
      );
      expect(streams[0].color_primaries ?? "unknown").toBe(
        toneMapped ? "bt709" : primaries,
      );
      expect(streams[0].color_space ?? "unknown").toBe(
        toneMapped ? "bt709" : matrix,
      );
      expect(fs.readFileSync(clip)).toEqual(original);
    },
  );
});

describe("codecs the player cannot decode", () => {
  // Make a two-second clip, index it as the scan would, and return its URL.
  async function indexed(name: string, video: string[], audio: string[]) {
    const clip = path.join(root, name);
    execFileSync(FFMPEG, [
      "-v",
      "error",
      "-nostdin",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=96x64:rate=12:duration=2",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:sample_rate=48000:duration=2",
      ...video,
      ...audio,
      clip,
    ]);
    const metadata = await extractMeta(clip, "video");
    const id = insert(
      name,
      clip,
      null,
      "done",
      "video",
      path.extname(name).slice(1),
    );
    db.prepare("UPDATE files SET codec = ?, meta = ? WHERE id = ?").run(
      metadata.codec,
      JSON.stringify(metadata.raw),
      id,
    );
    return { clip, url: `${base}/ws/${WS}/media/${id}` };
  }

  async function served(url: string): Promise<string[]> {
    const response = await fetch(url, authHeaders());
    expect(response.status).toBe(200);
    const report = execFileSync(
      FFPROBE,
      [
        "-v",
        "error",
        "-show_entries",
        "stream=codec_name",
        "-of",
        "compact=p=0:nk=1",
        "pipe:0",
      ],
      { input: Buffer.from(await response.arrayBuffer()), encoding: "utf8" },
    );
    return probeLines(report);
  }

  it.each([
    {
      name: "mpeg4.avi",
      video: ["-c:v", "mpeg4"],
      audio: ["-c:a", "libmp3lame"],
    },
    { name: "mpeg4.mp4", video: ["-c:v", "mpeg4"], audio: ["-c:a", "aac"] },
    {
      name: "mjpeg.mov",
      video: ["-c:v", "mjpeg"],
      audio: ["-c:a", "pcm_s16le"],
    },
  ])(
    "serves $name as an H.264 preview with AAC audio",
    async ({ name, video, audio }) => {
      const { clip, url } = await indexed(name, video, audio);
      const original = fs.readFileSync(clip);
      expect(await served(`${url}?t=0.5`)).toEqual(["h264", "aac"]);
      expect(fs.readFileSync(clip)).toEqual(original);
    },
  );

  it.each([
    { name: "mp2.mkv", codec: "mp2" },
    { name: "alac.mov", codec: "alac" },
    { name: "alaw.mkv", codec: "pcm_alaw" },
  ])(
    "copies the picture of $name and converts its audio to AAC",
    async ({ name, codec }) => {
      const { url } = await indexed(
        name,
        ["-c:v", "libx264", "-g", "6"],
        ["-c:a", codec],
      );
      expect(await served(url)).toEqual(["h264", "aac"]);
    },
  );

  it.each(["hevc.mp4", "hevc.mkv"])(
    "serves %s as a preview when the player asks for one",
    async (name) => {
      const { clip, url } = await indexed(
        name,
        ["-c:v", "libx265", "-tag:v", "hvc1", "-x265-params", "log-level=none"],
        ["-c:a", "aac"],
      );
      const original = fs.readFileSync(clip);
      expect(await served(`${url}?preview=1&t=0.5`)).toEqual(["h264", "aac"]);
      expect(fs.readFileSync(clip)).toEqual(original);
    },
  );

  it("copies HEVC out of a remux unless asked for a preview", async () => {
    const { url } = await indexed(
      "hevc-copy.mkv",
      ["-c:v", "libx265", "-tag:v", "hvc1", "-x265-params", "log-level=none"],
      ["-c:a", "aac"],
    );
    expect(await served(url)).toEqual(["hevc", "aac"]);
  });

  it("previews a remux whose copy FFmpeg refuses", async () => {
    // The MP4 muxer has no tag for VP8, so copying it out of MKV writes nothing.
    const { url } = await indexed(
      "vp8.mkv",
      ["-c:v", "libvpx"],
      ["-c:a", "libvorbis"],
    );
    expect(await served(url)).toEqual(["h264", "aac"]);
  });

  it.each([
    { name: "default-second-mpeg4.mkv", codec: "mpeg4" },
    { name: "default-second-vp8.mkv", codec: "libvpx" },
  ])(
    "previews $name with the audio track marked default",
    async ({ name, codec }) => {
      // A mono first track and a stereo default second one, told apart by
      // their channel count in the output.
      const clip = path.join(root, name);
      execFileSync(FFMPEG, [
        "-v",
        "error",
        "-nostdin",
        "-f",
        "lavfi",
        "-i",
        "testsrc2=size=96x64:rate=12:duration=2",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:sample_rate=48000:duration=2",
        "-map",
        "0:v",
        "-map",
        "1:a",
        "-map",
        "1:a",
        "-c:v",
        codec,
        "-c:a",
        "libvorbis",
        "-ac:a:0",
        "1",
        "-ac:a:1",
        "2",
        "-disposition:a:0",
        "0",
        "-disposition:a:1",
        "default",
        clip,
      ]);
      const metadata = await extractMeta(clip, "video");
      const id = insert(name, clip, null, "done", "video", "mkv");
      db.prepare("UPDATE files SET codec = ?, meta = ? WHERE id = ?").run(
        metadata.codec,
        JSON.stringify(metadata.raw),
        id,
      );
      const response = await fetch(
        `${base}/ws/${WS}/media/${id}`,
        authHeaders(),
      );
      expect(response.status).toBe(200);
      const streams = execFileSync(
        FFPROBE,
        [
          "-v",
          "error",
          "-show_entries",
          "stream=codec_name,channels",
          "-of",
          "compact=p=0:nk=1",
          "pipe:0",
        ],
        {
          input: Buffer.from(await response.arrayBuffer()),
          encoding: "utf8",
        },
      );
      expect(probeLines(streams)).toEqual(["h264", "aac|2"]);
    },
  );

  it("serves an MP4 or MOV with PCM audio as it is, with Range", async () => {
    const { clip, url } = await indexed(
      "pcm.mov",
      ["-c:v", "libx264"],
      ["-c:a", "pcm_s16le"],
    );
    const range = await fetch(url, {
      headers: { ...authHeader(), Range: "bytes=0-15" },
    });
    expect(range.status).toBe(206);
    expect(Buffer.from(await range.arrayBuffer())).toEqual(
      fs.readFileSync(clip).subarray(0, 16),
    );
  });
});

// Some tools write the cover's udta box before the tracks, so ffprobe lists the
// cover (attached_pic) as stream 0. ffmpeg's own MP4 muxer always puts it
// after, so the test moves the box. Moving it inside moov keeps moov's size,
// so the chunk offsets into mdat stay valid.
function moveCoverFirst(file: string) {
  const data = fs.readFileSync(file);
  const boxes = (buf: Buffer, start: number, end: number) => {
    const found: { type: string; start: number; end: number }[] = [];
    for (let at = start; at + 8 <= end;) {
      const size = buf.readUInt32BE(at);
      found.push({
        type: buf.toString("latin1", at + 4, at + 8),
        start: at,
        end: at + size,
      });
      at += size;
    }
    return found;
  };
  const moov = boxes(data, 0, data.length).find((b) => b.type === "moov")!;
  const children = boxes(data, moov.start + 8, moov.end);
  const udta = children.find((b) => b.type === "udta")!;
  const firstTrak = children.find((b) => b.type === "trak")!;
  const rest = children.filter((b) => b !== udta);
  const ordered = [
    ...rest.slice(0, rest.indexOf(firstTrak)),
    udta,
    ...rest.slice(rest.indexOf(firstTrak)),
  ];
  const body = Buffer.concat(ordered.map((b) => data.subarray(b.start, b.end)));
  body.copy(data, moov.start + 8);
  fs.writeFileSync(file, data);
}

describe("a cover picture listed before the video stream", () => {
  async function withCover(name: string, codec: string) {
    const clip = path.join(root, name);
    const cover = path.join(root, `${name}.png`);
    execFileSync(FFMPEG, [
      "-v",
      "error",
      "-nostdin",
      "-f",
      "lavfi",
      "-i",
      "color=c=red:size=64x64",
      "-frames:v",
      "1",
      cover,
    ]);
    execFileSync(FFMPEG, [
      "-v",
      "error",
      "-nostdin",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=96x64:rate=12:duration=2",
      "-i",
      cover,
      "-map",
      "0",
      "-map",
      "1",
      "-c:v:0",
      codec,
      "-c:v:1",
      "png",
      "-disposition:v:1",
      "attached_pic",
      clip,
    ]);
    moveCoverFirst(clip);
    const metadata = await extractMeta(clip, "video");
    const streams = (metadata.raw as { streams: { codec_name: string }[] })
      .streams;
    expect(streams[0].codec_name).toBe("png");
    const id = insert(name, clip, null, "done", "video", "mp4");
    db.prepare("UPDATE files SET codec = ?, meta = ? WHERE id = ?").run(
      metadata.codec,
      JSON.stringify(metadata.raw),
      id,
    );
    return { clip, codec: metadata.codec, url: `${base}/ws/${WS}/media/${id}` };
  }

  it("stores the picture's codec and serves an H.264 file as it is", async () => {
    const { clip, codec, url } = await withCover("cover-h264.mp4", "libx264");
    expect(codec).toBe("h264");
    const range = await fetch(url, {
      headers: { ...authHeader(), Range: "bytes=0-15" },
    });
    expect(range.status).toBe(206);
    expect(Buffer.from(await range.arrayBuffer())).toEqual(
      fs.readFileSync(clip).subarray(0, 16),
    );
  });

  it("previews the picture, not the cover", async () => {
    const { codec, url } = await withCover("cover-mpeg4.mp4", "mpeg4");
    expect(codec).toBe("mpeg4");
    const response = await fetch(url, authHeaders());
    expect(response.status).toBe(200);
    const { streams } = JSON.parse(
      execFileSync(
        FFPROBE,
        [
          "-v",
          "error",
          "-count_frames",
          "-select_streams",
          "v:0",
          "-show_entries",
          "stream=codec_name,width,nb_read_frames",
          "-of",
          "json",
          "pipe:0",
        ],
        { input: Buffer.from(await response.arrayBuffer()), encoding: "utf8" },
      ),
    ) as {
      streams: { codec_name: string; width: number; nb_read_frames: string }[];
    };
    expect(streams[0].codec_name).toBe("h264");
    expect(streams[0].width).toBe(96);
    expect(Number(streams[0].nb_read_frames)).toBeGreaterThan(12);
  });
});

describe("download", () => {
  it("serves the original bytes as an attachment", async () => {
    const r = await fetch(
      `${base}/ws/${WS}/download/${mediaId}`,
      authHeaders(),
    );
    expect(r.status).toBe(200);
    expect(r.headers.get("content-disposition")).toMatch(
      /^attachment; filename="[^"]+"; filename\*=UTF-8''/,
    );
    expect(Buffer.from(await r.arrayBuffer())).toEqual(
      fs.readFileSync(path.join(root, "a.mp4")),
    );
  });

  it("serves a remux container as-is, not remuxed", async () => {
    const r = await fetch(
      `${base}/ws/${WS}/download/${remuxId}`,
      authHeaders(),
    );
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).not.toBe("video/mp4");
    expect(Number(r.headers.get("content-length"))).toBe(
      fs.statSync(path.join(root, "real.mkv")).size,
    );
  });

  it("supports Range", async () => {
    const r = await fetch(`${base}/ws/${WS}/download/${mediaId}`, {
      headers: { ...authHeader(), Range: "bytes=2-5" },
    });
    expect(r.status).toBe(206);
    expect(r.headers.get("content-disposition")).toMatch(/^attachment;/);
    expect(await r.text()).toBe("2345");
  });

  it("refuses a file outside the scan root with 403", async () => {
    const r = await fetch(
      `${base}/ws/${WS}/download/${outsideMediaId}`,
      authHeaders(),
    );
    expect(r.status).toBe(403);
  });

  it("refuses a download without the token", async () => {
    const r = await fetch(`${base}/ws/${WS}/download/${mediaId}`);
    expect(r.status).toBe(401);
  });
});

describe("a peer's media", () => {
  const PEER = "11111111-2222-3333-4444-555555555555";
  const REMOTE = `remote:${PEER}:ab12`;
  let hostServer: Server;
  let relayBase: string;
  let relayServer: Server;
  let seen: { url?: string; range?: string; extra?: string }[];
  let hostClosed: Promise<void>;
  let onFailure: Mock<(failure: PeerFailure) => void>;
  let failWith: Error | null;
  let hostStatus: number;

  beforeAll(async () => {
    hostServer = http.createServer((req, res) => {
      seen.push({
        url: req.url,
        range: req.headers.range,
        extra: req.headers["x-evil"] as string | undefined,
      });
      if (req.url?.includes("/thumb/11")) {
        res.writeHead(200, {
          "content-type": "image/webp",
          etag: '"e1"',
          "cache-control": "max-age=5",
          "set-cookie": "a=b",
          "x-host-secret": "1",
          "access-control-allow-origin": "https://evil.example",
        });
        res.end("T");
        return;
      }
      const typed = /\/thumb\/1(5|6)$/.exec(req.url ?? "");
      if (typed) {
        const type = typed[1] === "5" ? "image/svg+xml" : "text/html";
        res.writeHead(200, { "content-type": type }).end("<x/>");
        return;
      }
      if (req.url?.endsWith("/download/17") || req.url?.endsWith("/media/17")) {
        res
          .writeHead(200, {
            "content-type": "video/mp4",
            "content-disposition": 'inline; filename="a.mp4"',
          })
          .end("V");
        return;
      }
      if (req.url?.includes("/thumb/14")) {
        res.writeHead(304, { etag: '"e1"' }).end();
        return;
      }
      if (req.url?.includes("/thumb/12")) {
        res.writeHead(302, { location: "http://192.0.2.1/" }).end();
        return;
      }
      if (req.url?.includes("/thumb/9")) {
        res.writeHead(200, { "content-type": "image/webp" });
        res.write("part");
        hostClosed = new Promise((resolve) => req.on("close", resolve));
        return;
      }
      res.writeHead(hostStatus, { "content-type": "image/webp" }).end("T");
    });
    await new Promise<void>((r) => hostServer.listen(0, "127.0.0.1", r));
    const hostPort = (hostServer.address() as { port: number }).port;
    const client = {
      media: (p: string, headers: Record<string, string>) => {
        if (failWith) return Promise.reject(failWith);
        // A header Node refuses to send on: the relay itself fails.
        if (p.includes("/thumb/13"))
          return Promise.resolve(
            Object.assign(Readable.from(["T"]), {
              statusCode: 200,
              headers: { "content-type": "image/webp", etag: '"e\u0007"' },
            }),
          );
        return new Promise<http.IncomingMessage>((resolve, reject) =>
          http
            .get(`http://127.0.0.1:${hostPort}${p}`, { headers }, resolve)
            .on("error", reject),
        );
      },
    } as unknown as PeerClient;
    onFailure = vi.fn<(failure: PeerFailure) => void>();
    ({ server: relayServer } = await startServer(
      () => null,
      TOKEN,
      (id, kind, fileId, search, req, res) => {
        if (!id.startsWith(`remote:${PEER}:`)) return false;
        relayPeerMedia(
          client,
          id.slice(id.lastIndexOf(":") + 1),
          kind,
          fileId,
          search,
          req,
          res,
          onFailure,
        );
        return true;
      },
    ));
    relayBase = `http://127.0.0.1:${(relayServer.address() as { port: number }).port}`;
  });
  afterAll(async () => {
    await new Promise<void>((r) => relayServer.close(() => r()));
    hostServer.closeAllConnections();
    await new Promise<void>((r) => hostServer.close(() => r()));
  });
  const reset = () => {
    seen = [];
    failWith = null;
    hostStatus = 200;
    onFailure.mockClear();
  };

  it.each([REMOTE, encodeURIComponent(REMOTE)])(
    "relays %s to the host with the host's own ID and the range",
    async (id) => {
      reset();
      const r = await fetch(`${relayBase}/ws/${id}/thumb/7?t=3`, {
        headers: { ...authHeader(), Range: "bytes=0-1", "X-Evil": "1" },
      });
      expect(r.status).toBe(200);
      expect(await r.text()).toBe("T");
      expect(seen).toEqual([
        { url: "/ws/ab12/thumb/7?t=3", range: "bytes=0-1", extra: undefined },
      ]);
    },
  );

  it("needs the local token", async () => {
    reset();
    const r = await fetch(`${relayBase}/ws/${REMOTE}/thumb/7`);
    expect(r.status).toBe(401);
    expect(seen).toEqual([]);
  });

  it("answers 404 for an unknown peer and for the all-workspaces view", async () => {
    reset();
    const other = `remote:99999999-2222-3333-4444-555555555555:ab12`;
    for (const id of [other, `remote:${PEER}:__all__`]) {
      const r = await fetch(`${relayBase}/ws/${id}/thumb/7`, authHeaders());
      expect(r.status).toBe(404);
    }
  });

  it("reports a host that refuses the token and answers 401", async () => {
    reset();
    hostStatus = 401;
    const r = await fetch(`${relayBase}/ws/${REMOTE}/media/7`, authHeaders());
    expect(r.status).toBe(401);
    expect(onFailure).toHaveBeenCalledWith("unauthorized");
  });

  it("answers 504 offline and 502 otherwise, reporting the failure", async () => {
    reset();
    failWith = new PeerError("offline");
    let r = await fetch(`${relayBase}/ws/${REMOTE}/media/7`, authHeaders());
    expect(r.status).toBe(504);
    expect(onFailure).toHaveBeenCalledWith("offline");
    failWith = new PeerError("cert_changed");
    r = await fetch(`${relayBase}/ws/${REMOTE}/media/7`, authHeaders());
    expect(r.status).toBe(502);
    expect(onFailure).toHaveBeenCalledWith("cert_changed");
  });

  it("answers 504 to a host that took too long, and hands the failure on", async () => {
    reset();
    failWith = new PeerError("timeout");
    const r = await fetch(`${relayBase}/ws/${REMOTE}/media/7`, authHeaders());
    expect(r.status).toBe(504);
    expect(onFailure).toHaveBeenCalledWith("timeout");
  });

  it("passes on only the response headers a player needs", async () => {
    reset();
    const r = await fetch(`${relayBase}/ws/${REMOTE}/thumb/11`, authHeaders());
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/webp");
    expect(r.headers.get("etag")).toBe('"e1"');
    expect(r.headers.get("cache-control")).toBe("max-age=5");
    expect(r.headers.get("set-cookie")).toBeNull();
    expect(r.headers.get("x-host-secret")).toBeNull();
    expect(r.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("sends a type the media server would not send as application/octet-stream", async () => {
    reset();
    for (const id of [15, 16]) {
      const r = await fetch(
        `${relayBase}/ws/${REMOTE}/thumb/${id}`,
        authHeaders(),
      );
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toBe("application/octet-stream");
    }
  });

  it("sends a download as an attachment and no disposition on other kinds", async () => {
    reset();
    const download = await fetch(
      `${relayBase}/ws/${REMOTE}/download/17`,
      authHeaders(),
    );
    expect(download.headers.get("content-type")).toBe("video/mp4");
    expect(download.headers.get("content-disposition")).toBe("attachment");
    const media = await fetch(
      `${relayBase}/ws/${REMOTE}/media/17`,
      authHeaders(),
    );
    expect(media.headers.get("content-disposition")).toBeNull();
  });

  it("answers 502 to a redirect from the host, without reporting it", async () => {
    reset();
    const r = await fetch(`${relayBase}/ws/${REMOTE}/thumb/12`, {
      ...authHeaders(),
      redirect: "manual",
    });
    expect(r.status).toBe(502);
    expect(r.headers.get("location")).toBeNull();
    expect(onFailure).not.toHaveBeenCalled();
  });

  it("relays a 304 to a revalidating player", async () => {
    reset();
    const r = await fetch(`${relayBase}/ws/${REMOTE}/thumb/14`, {
      headers: { ...authHeader(), "If-None-Match": '"e1"' },
    });
    expect(r.status).toBe(304);
    expect(r.headers.get("etag")).toBe('"e1"');
    expect(onFailure).not.toHaveBeenCalled();
  });

  it("answers 502 to an unexpected error from the client, without reporting it", async () => {
    reset();
    failWith = new Error("boom");
    const r = await fetch(`${relayBase}/ws/${REMOTE}/media/7`, authHeaders());
    expect(r.status).toBe(502);
    expect(onFailure).not.toHaveBeenCalled();
  });

  it("answers 502 when relaying the answer fails, without reporting the peer", async () => {
    reset();
    const r = await fetch(`${relayBase}/ws/${REMOTE}/thumb/13`, authHeaders());
    expect(r.status).toBe(502);
    expect(onFailure).not.toHaveBeenCalled();
  });

  it("destroys the upstream when the client goes away", async () => {
    reset();
    const ctl = new AbortController();
    const r = await fetch(`${relayBase}/ws/${REMOTE}/thumb/9`, {
      ...authHeaders(),
      signal: ctl.signal,
    });
    expect(r.status).toBe(200);
    ctl.abort();
    await hostClosed;
  });
});

describe("contentDisposition", () => {
  it("keeps an ASCII name", () =>
    expect(contentDisposition("clip.mp4")).toBe(
      `attachment; filename="clip.mp4"; filename*=UTF-8''clip.mp4`,
    ));
  it("encodes non-ASCII and replaces it in the fallback", () =>
    expect(contentDisposition("旅行 1.mkv")).toBe(
      `attachment; filename="__ 1.mkv"; filename*=UTF-8''%E6%97%85%E8%A1%8C%201.mkv`,
    ));
  it("drops quotes, backslashes and control characters from the fallback", () =>
    expect(contentDisposition('a"b\\c\n.mp4')).toBe(
      `attachment; filename="a_b_c_.mp4"; filename*=UTF-8''a%22b%5Cc%0A.mp4`,
    ));
});

describe("pet spritesheets", () => {
  const ID = "meguri:a#b ねこ";
  const SHEET = Buffer.from("a pet's sheet");
  const url = (id: string) =>
    `${petBase}/pets/${encodeURIComponent(id)}/spritesheet?v=1-2`;
  const petSheet = vi.fn<(id: string) => Promise<string | null>>();
  let petBase = "";
  let petServer: Server;
  let dir = "";

  beforeAll(async () => {
    // The server wants the real path, and macOS's temp folder is behind a link.
    dir = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "meguri-srv-pet-")),
    );
    const file = path.join(dir, "sheet.png");
    fs.writeFileSync(file, SHEET);
    petSheet.mockImplementation((id) =>
      Promise.resolve(id === ID ? file : null),
    );
    ({ server: petServer } = await startServer(
      () => null,
      TOKEN,
      undefined,
      petSheet,
    ));
    petBase = `http://127.0.0.1:${(petServer.address() as { port: number }).port}`;
  });
  afterAll(async () => {
    await new Promise<void>((r) => petServer.close(() => r()));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("serves a pet's sheet, cached for good under its version", async () => {
    const res = await fetch(url(ID), authHeaders());
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("cache-control")).toBe(
      "private, max-age=31536000, immutable",
    );
    expect(Buffer.from(await res.arrayBuffer())).toEqual(SHEET);
  });

  it("needs the token before looking anything up", async () => {
    petSheet.mockClear();
    expect((await fetch(url(ID))).status).toBe(401);
    expect(petSheet).not.toHaveBeenCalled();
  });

  it("answers 404 for an unknown pet", async () => {
    expect((await fetch(url("meguri:nope"), authHeaders())).status).toBe(404);
  });

  it("answers 400 for a malformed escape", async () => {
    const res = await fetch(
      `${petBase}/pets/%E0%A4%A/spritesheet`,
      authHeaders(),
    );
    expect(res.status).toBe(400);
  });

  it("answers 404 when the server was given no pets", async () => {
    const res = await fetch(
      `${base}/pets/${encodeURIComponent(ID)}/spritesheet`,
      authHeaders(),
    );
    expect(res.status).toBe(404);
  });
});

// Launching the app on a prepared profile, and recording a page. Everything
// here runs inside isolate.sh, where /mnt is the sample library.
/* global window -- used inside page.evaluate() */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { electronLaunchOptions } from "../../../scripts/electron-launch.cjs";
import { repoRoot, sleep, waitReady } from "../lib.mjs";
import { capturesDir, workDir } from "./paths.mjs";

const require = createRequire(path.join(repoRoot, "package.json"));
const { _electron } = require("@playwright/test");

// Checked before anything else: outside isolate.sh, /mnt is the real one.
if (!process.env.OVERVIEW_ISOLATED) {
  throw new Error("Run this through isolate.sh.");
}

export const VIDEOS = "/mnt/Videos";
export const TRAVEL = "/mnt/Travel";
const PROFILES = "/mnt/.meguri";
// The app keeps absolute thumbnail paths, so the prepared profile is copied
// back to the path it was made at rather than used from where it is saved.
const STUDIO = path.join(PROFILES, "studio");
const PREPARED = path.join(PROFILES, "studio.prepared");

/** An empty profile directory for one of the made-up PCs. */
export function emptyProfile(name) {
  const dir = path.join(PROFILES, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** The main PC's profile as prepare-profile.mjs left it. */
export function preparedProfile() {
  if (!fs.existsSync(PREPARED)) {
    throw new Error("No prepared profile. Run prepare-profile.mjs first.");
  }
  const dir = emptyProfile("studio");
  fs.cpSync(PREPARED, dir, { recursive: true });
  return dir;
}

export function savePreparedProfile() {
  fs.rmSync(PREPARED, { recursive: true, force: true });
  fs.cpSync(STUDIO, PREPARED, { recursive: true });
}

/** Launches the app at 1280x720, drawn at twice that for a sharp recording. */
export async function launch({
  profile,
  root,
  theme = "github-light",
  prefs = {},
}) {
  // No startup update check, as in ../lib.mjs.
  const config = path.join(profile, "config.json");
  if (!fs.existsSync(config)) {
    fs.writeFileSync(config, JSON.stringify({ update: { autoCheck: false } }));
  }
  const app = await _electron.launch(
    electronLaunchOptions({
      args: [
        `--user-data-dir=${profile}`,
        "--force-device-scale-factor=2",
        "--enable-unsafe-swiftshader",
        // Chromium's own sandbox cannot start inside the namespaces.
        "--no-sandbox",
      ],
      env: { MEGURI_DISABLE_TRAY: "1", MEGURI_ROOT: root },
    }),
  );
  const close = () => app.close().catch(() => {});
  try {
    // Never record, or write to, a profile that is not the throwaway one.
    const userData = await app.evaluate(({ app }) => app.getPath("userData"));
    if (userData !== profile) {
      throw new Error(`The profile is not isolated: ${userData}`);
    }
    const page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    await app.evaluate(({ BrowserWindow }) => {
      const [win] = BrowserWindow.getAllWindows();
      win.setBounds({ x: 0, y: 0, width: 1280, height: 720 });
    });
    await page.evaluate(
      ([theme, prefs]) => {
        localStorage.setItem("meguri.lang", "en");
        localStorage.setItem("meguri.tours", JSON.stringify(["first-launch"]));
        localStorage.setItem("meguri.theme", theme);
        localStorage.removeItem("meguri.appearance");
        const saved = JSON.parse(localStorage.getItem("meguri.prefs") || "{}");
        localStorage.setItem(
          "meguri.prefs",
          JSON.stringify({ ...saved, ...prefs }),
        );
      },
      [theme, prefs],
    );
    await page.reload();
    await waitReady(page);
    return { page, close };
  } catch (err) {
    await close();
    throw err;
  }
}

/** Runs one scene; on failure, leaves a screenshot and a non-zero exit code. */
export async function scene(name, page, play) {
  try {
    await play();
  } catch (err) {
    const file = path.join(workDir, `error-${name}.png`);
    await page.screenshot({ path: file }).catch(() => {});
    console.error(`${name} failed; the page at that moment: ${file}`);
    throw err;
  }
}

/** Adds a tag to one file of the library, by file name. */
export async function addTag(page, file, name) {
  await page.evaluate(
    async ([file, name]) => {
      const { items } = await window.api.invoke("files_search", { query: {} });
      const { id, workspaceId } = items.find((f) => f.relPath.endsWith(file));
      await window.api.invoke("file_add_tag", { id, workspaceId, name });
    },
    [file, name],
  );
}

const easeCubic = (k) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2);
const easeQuad = (k) => (k < 0.5 ? 2 * k ** 2 : 1 - (-2 * k + 2) ** 2 / 2);

/**
 * Records a page to captures/<name>/ through a CDP screencast: the frames as
 * JPEG, and log.json with their times, the pointer's path and the marks the
 * edit (timeline.py) cuts at. The pointer itself is not in the frames;
 * render.py draws it, so the camera can zoom without scaling it.
 */
export async function record(page, name, { width = 1280, height = 720 } = {}) {
  const dir = path.join(capturesDir, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  const pointer = [];
  const marks = [];
  const writes = [];
  const now = () => Date.now() / 1000;
  let cursor = { x: width * 0.6, y: height * 0.55 };
  const track = (pressed = 0) =>
    pointer.push([now(), cursor.x, cursor.y, pressed]);

  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    const file = `f${String(frames.length).padStart(5, "0")}.jpg`;
    writes.push(
      fs.promises.writeFile(path.join(dir, file), Buffer.from(data, "base64")),
    );
    frames.push([metadata.timestamp, file]);
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: 88,
    everyNthFrame: 1,
    maxWidth: 3840,
    maxHeight: 3840,
  });
  track();

  async function move(x, y, ms) {
    const from = { ...cursor };
    const duration =
      ms ?? Math.min(900, 300 + Math.hypot(x - from.x, y - from.y) * 0.8);
    const start = Date.now();
    for (let k = 0; k < 1;) {
      k = Math.min(1, (Date.now() - start) / duration);
      const e = easeCubic(k);
      cursor = { x: from.x + (x - from.x) * e, y: from.y + (y - from.y) * e };
      track();
      await page.mouse.move(cursor.x, cursor.y);
      if (k < 1) await sleep(14);
    }
  }

  /** Moves to a point of an element, given as fractions of its box. */
  async function moveTo(locator, { fx = 0.5, fy = 0.5, ms } = {}) {
    await locator.waitFor({ timeout: 15_000 });
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    await move(box.x + box.width * fx, box.y + box.height * fy, ms);
    return box;
  }

  async function press() {
    track(1);
    await page.mouse.down();
    await sleep(70);
    await page.mouse.up();
    track();
  }

  async function click(locator, options) {
    await moveTo(locator, options);
    await sleep(180);
    await press();
  }

  async function wheel(distance, ms) {
    const steps = Math.round(ms / 33);
    const start = Date.now();
    let done = 0;
    for (let i = 1; i <= steps; i++) {
      const target = distance * easeQuad(i / steps);
      await page.mouse.wheel(0, target - done);
      done = target;
      await sleep(Math.max(0, start + (i / steps) * ms - Date.now()));
    }
  }

  async function type(text) {
    for (const char of text) {
      await page.keyboard.type(char);
      await sleep(170);
    }
  }

  async function stop() {
    await sleep(200);
    const end = now();
    await cdp.send("Page.stopScreencast");
    await sleep(300);
    await Promise.all(writes);
    fs.writeFileSync(
      path.join(dir, "log.json"),
      JSON.stringify({ width, height, end, frames, pointer, marks }),
    );
    const seconds = end - frames[0][0];
    console.log(
      `${name}: ${seconds.toFixed(1)} s, ${(frames.length / seconds).toFixed(1)} fps`,
    );
  }

  const mark = (label, detail = null) => marks.push([now(), label, detail]);
  return { mark, move, moveTo, press, click, wheel, type, stop };
}

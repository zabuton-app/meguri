/* global window, location, document -- used inside page.evaluate(), which runs in the app */
// Capture the Microsoft Store screenshots (store/microsoft/screenshots/<lang>/)
// and super hero art (store/microsoft/hero/<lang>.png), 1920×1080 each, in
// every language the app ships. The app is shot in a light theme, then framed
// on the brand's beige with the headline from store/microsoft/screenshots.json,
// laid out in a hidden window of the same Electron (as shoot-social-preview.mjs).
//
// Everything is set up in English (the helpers in lib.mjs expect it), then the
// language is switched for the shots; each scene is reached by URL, storage or
// file name, not by labels, so it works in every language.
//
// The remote access scenes pair a phone (a mobile-sized Chromium) through the
// home network address, so run it inside fake-network.sh: the host then listens
// on made-up addresses only, and no real address or tailnet name is captured.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";
import {
  hideToasts,
  launchApp,
  repoRoot,
  resolveMediaRoot,
  seedTags,
  setTheme,
  sleep,
  waitReady,
} from "./lib.mjs";

const WIDTH = 1920;
const HEIGHT = 1080;
// The app's window, 16:9 so it fits the frame whole (the audio player sits at
// its bottom edge), scaled into it.
const WINDOW = { width: 1600, height: 900 };
const THEME = "gruvbox-light";
const LANGS = ["en", "ja", "ko", "zh-CN", "es", "fr"];
const SCENES = [
  "grid",
  "search",
  "detail",
  "discover",
  "list",
  "audio",
  "remote",
  "phone",
];
// The made-up home network address of fake-network.sh, and the phone.
const HOME_ADDRESS = "192.168.1.20";
const PHONE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  userAgent:
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
  // The host's own certificate, which a phone accepts once.
  ignoreHTTPSErrors: true,
  colorScheme: "light",
  locale: "en-US",
};

const storeDir = path.join(repoRoot, "store/microsoft");
const captions = JSON.parse(
  fs.readFileSync(path.join(storeDir, "screenshots.json"), "utf8"),
);

const RATINGS = {
  "bbb-10s.mp4": 5,
  "jellyfish-10s.mp4": 4,
  "sintel-10s.mp4": 4,
  "photo-1.jpg": 4,
  "photo-3.jpg": 5,
  "photo-6.jpg": 3,
  "photo-7.jpg": 5,
  "photo-10.jpg": 4,
  "Morning Coast.mp3": 5,
};
const FAVORITES = ["bbb-10s.mp4", "photo-7.jpg", "photo-10.jpg"];

// Brand colors: zabuton-main-beige-navy.
const BEIGE = "#fceedb";
const NAVY = "#0c2232";
const FONTS = {
  ja: '"Noto Sans CJK JP", "Yu Gothic UI", "Hiragino Sans", sans-serif',
  ko: '"Noto Sans CJK KR", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif',
  "zh-CN":
    '"Noto Sans CJK SC", "Microsoft YaHei UI", "PingFang SC", sans-serif',
};
const LATIN = 'system-ui, -apple-system, "Segoe UI", "Noto Sans", sans-serif';

let browser;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-store-"));
// The title bar shows the library's path: scan a copy under a neutral name,
// not the folder the media happens to live in on this machine.
const library = path.join(os.tmpdir(), "My Library");
fs.rmSync(library, { recursive: true, force: true });
fs.cpSync(resolveMediaRoot(), library, { recursive: true });
const { app, page, close } = await launchApp({
  mediaRoot: library,
  ...WINDOW,
});

/** Reload in the current language and wait for the list, without English labels. */
async function settle(ms = 1500) {
  await page.reload();
  await page
    .locator('[data-testid="media-card"], [data-slot="media-row"]')
    .first()
    .waitFor({ timeout: 60_000 });
  await hideToasts(page);
  await sleep(ms);
}

async function setView(view) {
  await page.evaluate((v) => {
    localStorage.setItem("meguri.view", v);
    location.hash = "#/";
  }, view);
  await settle();
}

// Set up by pairPhone(): the paired phone, the host's address, and the video
// it opens.
let phone;
let hostUrl;
let video;

/** Turn remote access on and pair the phone through the home network. */
async function pairPhone(browser) {
  await page.evaluate(() =>
    window.api.invoke("remote_access_set", { enabled: true, shareAll: true }),
  );
  let state;
  for (let i = 0; i < 40; i += 1) {
    state = await page.evaluate(() => window.api.invoke("remote_access_get"));
    if (state.listening.some((l) => l.address === HOME_ADDRESS && !l.error))
      break;
    await sleep(250);
  }
  const pairing = await page.evaluate(() =>
    window.api.invoke("remote_pairing_start"),
  );
  const code = pairing.codes.find((c) => c.address === HOME_ADDRESS);
  if (!code) {
    throw new Error(
      `no pairing code for ${HOME_ADDRESS}: run inside fake-network.sh`,
    );
  }
  hostUrl = `https://${HOME_ADDRESS}:${state.port}/`;
  phone = await (await browser.newContext(PHONE)).newPage();
  await phone.goto(code.url);
  const name = phone.getByLabel("Device name");
  await name.waitFor();
  await name.fill("Pixel");
  await phone.getByRole("button", { name: "Pair", exact: true }).click();
  // Watch Later is listed beside the workspace, so the phone asks which to
  // open first, and keeps the choice.
  await phone.getByRole("button", { name: /^My Library/ }).click();
  await phone.locator('input[type="search"]').waitFor({ timeout: 30_000 });
  video = await page.evaluate(async () => {
    const { items } = await window.api.invoke("files_search", { query: {} });
    const f = items.find((i) => i.relPath.endsWith("bbb-10s.mp4"));
    return { id: f.id, workspaceId: f.workspaceId };
  });
}

/** The phone's library as a list, a video, and the library as a grid. */
async function shootPhone(lang) {
  const shots = [];
  const shoot = async (name) => {
    const file = path.join(tmp, `phone-${name}.png`);
    await phone.screenshot({ path: file });
    shots.push(file);
  };
  const library = async (view) => {
    await phone.evaluate(
      ({ l, v }) => {
        localStorage.setItem("meguri.lang", l);
        localStorage.setItem("meguri-phone-view", v);
      },
      { l: lang, v: view },
    );
    await phone.goto(hostUrl);
    await phone.locator('input[type="search"]').waitFor();
    await sleep(3000);
  };
  await library("list");
  await shoot("list");
  await phone.goto(
    `${hostUrl}?w=${encodeURIComponent(video.workspaceId)}&f=${video.id}`,
  );
  await phone.locator("video").waitFor();
  await sleep(2500);
  // A frame from the middle of the video, not its black first frame.
  await phone.evaluate(async () => {
    const v = document.querySelector("video");
    v.pause();
    v.currentTime = 7;
    await new Promise((r) => v.addEventListener("seeked", r, { once: true }));
  });
  await sleep(1500);
  await shoot("player");
  await library("grid");
  await shoot("grid");
  return shots;
}

async function shootScene(scene) {
  switch (scene) {
    case "remote": {
      // Reload first, so the settings come up in the current language.
      await setView("grid");
      await page.evaluate(() => {
        location.hash = "#/settings?tab=remote";
      });
      const settings = page.getByRole("dialog");
      await settings.waitFor();
      // "Open on a paired phone": the QR code a paired phone opens the
      // library with, rather than a pairing code with its countdown.
      await settings
        .locator('[role="group"] button[aria-pressed]')
        .nth(1)
        .click();
      await settings.locator("img").first().waitFor();
      await sleep(1500);
      break;
    }
    case "grid":
      await setView("grid");
      break;
    case "search":
      await setView("grid");
      await page.locator('[data-slot="search-trigger"]').click();
      await sleep(600);
      await page.keyboard.type("tag:landscape");
      await sleep(600);
      await page.keyboard.press("Enter");
      await sleep(600);
      await page.keyboard.press("Enter");
      await sleep(2000);
      break;
    case "detail":
      await setView("grid");
      await page
        .getByRole("link", { name: /bbb-10s\.mp4/ })
        .first()
        .click();
      await page.getByRole("dialog").waitFor();
      await sleep(2500);
      // Down to the scenes, the rating and the tags under the player.
      await page.mouse.move(WINDOW.width / 2, WINDOW.height * 0.75);
      await page.mouse.wheel(0, 520);
      await sleep(1500);
      break;
    case "discover":
      await setView("grid");
      await page.evaluate(() => {
        location.hash = "#/discover";
      });
      await page.getByRole("dialog").waitFor();
      await sleep(2000);
      // Discovery starts on a random file; a track shows only a note icon,
      // so step on to a picture or a video.
      for (let i = 0; i < 15; i += 1) {
        const shown = await page.evaluate(() =>
          [
            ...document.querySelectorAll(
              '[role="dialog"] img, [role="dialog"] video',
            ),
          ].some((e) => e.getBoundingClientRect().width > 600),
        );
        if (shown) break;
        await page.keyboard.press("ArrowRight");
        await sleep(1200);
      }
      await sleep(1500);
      break;
    case "list":
      await setView("list");
      break;
    case "audio":
      await setView("grid");
      await page
        .getByRole("link", { name: /Morning Coast\.mp3/ })
        .first()
        .click();
      await sleep(4000);
      break;
  }
  const file = path.join(tmp, `${scene}.png`);
  await page.screenshot({ path: file });
  await page.keyboard.press("Escape");
  return file;
}

/** Three phone screens side by side under the headline, like the window. */
function phonesHtml({ lang, shots, title, sub }) {
  const font = FONTS[lang] ?? LATIN;
  const phones = shots
    .map(
      (s) => `<div class="phone"><img src="${path.basename(s)}" alt=""></div>`,
    )
    .join("");
  return `<!doctype html><html lang="${lang}"><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  body { width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden;
    background: ${BEIGE}; color: ${NAVY}; font-family: ${font}; }
  .text { position: absolute; left: 0; right: 0; top: 70px; text-align: center; }
  h1 { font-size: 64px; font-weight: 800; letter-spacing: -0.5px; line-height: 1.15; }
  p { margin-top: 20px; font-size: 28px; font-weight: 500; opacity: .78; }
  .phones { position: absolute; left: 0; right: 0; top: 238px; display: flex;
    justify-content: center; gap: 56px; }
  .phone { width: 360px; border-radius: 28px; overflow: hidden;
    box-shadow: 0 24px 60px rgba(12, 34, 50, .22), 0 4px 14px rgba(12, 34, 50, .14); }
  .phone img { display: block; width: 100%; }
  </style><body><div class="text"><h1>${title}</h1><p>${sub}</p></div>
  <div class="phones">${phones}</div></body></html>`;
}

function frameHtml({ lang, shot, title, sub }) {
  const font = FONTS[lang] ?? LATIN;
  const text = title
    ? `<div class="text"><h1>${title}</h1><p>${sub}</p></div>`
    : "";
  // With a headline the window sits below it and runs off the bottom edge;
  // without one (the hero art) it is centered.
  const win = title
    ? "left: 256px; top: 238px; width: 1408px;"
    : "left: 160px; top: 90px; width: 1600px;";
  return `<!doctype html><html lang="${lang}"><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  body { width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden;
    background: ${BEIGE}; color: ${NAVY}; font-family: ${font}; }
  .text { position: absolute; left: 0; right: 0; top: 70px; text-align: center; }
  h1 { font-size: 64px; font-weight: 800; letter-spacing: -0.5px; line-height: 1.15; }
  p { margin-top: 20px; font-size: 28px; font-weight: 500; opacity: .78; }
  .win { position: absolute; ${win} border-radius: 16px; overflow: hidden;
    box-shadow: 0 24px 60px rgba(12, 34, 50, .22), 0 4px 14px rgba(12, 34, 50, .14); }
  .win img { display: block; width: 100%; }
  </style><body>${text}<div class="win"><img src="${path.basename(shot)}" alt=""></div></body></html>`;
}

async function compose(html, out) {
  const htmlFile = path.join(tmp, "frame.html");
  fs.writeFileSync(htmlFile, html);
  // A window of its own, made and loaded by main, so the app's navigation
  // guards (renderer-initiated navigations only) do not apply.
  const png = await app.evaluate(
    async ({ BrowserWindow }, { file, width, height }) => {
      const win = new BrowserWindow({
        width,
        height,
        show: false,
        useContentSize: true,
        paintWhenInitiallyHidden: true,
        webPreferences: { javascript: false },
      });
      await win.loadFile(file);
      await new Promise((r) => setTimeout(r, 600));
      const image = await win.capturePage({ x: 0, y: 0, width, height });
      win.destroy();
      return image.toPNG().toString("base64");
    },
    { file: htmlFile, width: WIDTH, height: HEIGHT },
  );
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, Buffer.from(png, "base64"));
  console.log(`wrote ${path.relative(repoRoot, out)}`);
}

try {
  await waitReady(page);
  await page.evaluate(
    async ({ ratings, favorites }) => {
      const { items } = await window.api.invoke("files_search", { query: {} });
      for (const { id, workspaceId, relPath } of items) {
        const name = relPath.split("/").pop();
        if (ratings[name]) {
          await window.api.invoke("file_set_rating", {
            id,
            workspaceId,
            rating: ratings[name],
          });
        }
        if (favorites.includes(name)) {
          await window.api.invoke("file_set_favorite", {
            id,
            workspaceId,
            favorite: true,
          });
        }
      }
      // The pet would walk across the shots.
      const key = "meguri.prefs";
      const prefs = JSON.parse(localStorage.getItem(key) || "{}");
      localStorage.setItem(
        key,
        JSON.stringify({ ...prefs, petVisible: false }),
      );
    },
    { ratings: RATINGS, favorites: FAVORITES },
  );
  await seedTags(page);
  await setTheme(page, THEME);

  const only = process.env.STORE_LANGS?.split(",") ?? LANGS;
  // STORE_SCENES=discover reshoots some scenes only (and skips the hero art).
  const onlyScenes = process.env.STORE_SCENES?.split(",");
  if (!onlyScenes || onlyScenes.some((s) => s === "remote" || s === "phone")) {
    browser = await chromium.launch();
    await pairPhone(browser);
  }
  for (const lang of only) {
    await page.evaluate((l) => localStorage.setItem("meguri.lang", l), lang);
    for (const [i, scene] of SCENES.entries()) {
      if (onlyScenes && !onlyScenes.includes(scene)) continue;
      const [title, sub] = captions[scene][lang];
      const n = String(i + 1).padStart(2, "0");
      const out = path.join(storeDir, "screenshots", lang, `${n}-${scene}.png`);
      if (scene === "phone") {
        const shots = await shootPhone(lang);
        await compose(phonesHtml({ lang, shots, title, sub }), out);
        continue;
      }
      const shot = await shootScene(scene);
      await compose(frameHtml({ lang, shot, title, sub }), out);
    }
    if (onlyScenes) continue;
    // Hero art: the grid with no text (the Store lays its own over it).
    await setView("grid");
    const shot = path.join(tmp, "hero.png");
    await page.screenshot({ path: shot });
    await compose(
      frameHtml({ lang, shot }),
      path.join(storeDir, "hero", `${lang}.png`),
    );
  }
} finally {
  await browser?.close().catch(() => {});
  await close();
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.rmSync(library, { recursive: true, force: true });
}

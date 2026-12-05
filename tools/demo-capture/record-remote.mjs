/* global window -- used inside page.evaluate(), which runs in the app */
// Capture remote access (docs/assets/):
//   remote-settings.png — Settings → Remote access on the desktop
//   phone-pair.png      — the pairing page on the phone
//   phone-list.png      — the library as a list on the phone
//   phone-grid.png      — the library as a grid on the phone
//   phone-player.png    — a video with the player and its scenes
//   phone.gif           — open a video, seek with the frame preview, swipe on
//   remote-phone.png    — the list, the player and the grid side by side
//   tablet.png          — the tablet layout with the workspace rail
//
// Run inside fake-network.sh, so the host listens on made-up addresses only
// and no real address or tailnet name is captured. The phone is a
// mobile-sized Chromium in the same network namespace, paired through the
// made-up home network address. Tailscale's certificate stays off: its CLI
// would report the real machine's name.
//
//   tools/demo-capture/fake-network.sh xvfb-run -a -s "-screen 0 1920x1200x24" \
//     env MEGURI_DEMO_MEDIA=/tmp/Videos node tools/demo-capture/record-remote.mjs
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";
import {
  assetsDir,
  ffmpegPath,
  launchApp,
  resolveMediaRoot,
  screenshotTo,
  setTheme,
  sleep,
  startRecording,
  waitReady,
} from "./lib.mjs";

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
  locale: "en-US",
};

// [rating, favorite] by file name.
const MARKS = {
  "bbb-10s.mp4": [5, true],
  "jellyfish-10s.mp4": [4, false],
  "sintel-10s.mp4": [4, true],
  "Morning Coast.mp3": [3, false],
  "Night Drive.mp3": [5, true],
  "Quiet Garden.mp3": [2, false],
  "photo-1.jpg": [4, false],
  "photo-6.jpg": [5, true],
  "photo-11.jpg": [3, false],
};

const mediaRoot = resolveMediaRoot();
const { page: desk, close } = await launchApp({
  mediaRoot,
  width: 1440,
  height: 900,
});
let browser;
try {
  await waitReady(desk);
  // The phone and the tablet follow the desktop's theme; light reads better
  // in the README.
  await setTheme(desk, "gruvbox-light");
  // Ratings and favorites by file name, so the lists show their stars and
  // hearts (the sample library carries none).
  await desk.evaluate(async (marks) => {
    const { items } = await window.api.invoke("files_search", { query: {} });
    for (const f of items) {
      const name = f.relPath.split("/").pop();
      const mark = marks[name];
      if (!mark) continue;
      const target = { id: f.id, workspaceId: f.workspaceId };
      await window.api.invoke("file_set_rating", {
        ...target,
        rating: mark[0],
      });
      if (mark[1])
        await window.api.invoke("file_set_favorite", {
          ...target,
          favorite: true,
        });
    }
  }, MARKS);

  // Remote access on, every workspace shared.
  await desk.evaluate(() =>
    window.api.invoke("remote_access_set", { enabled: true, shareAll: true }),
  );
  let state;
  for (let i = 0; i < 40; i += 1) {
    state = await desk.evaluate(() => window.api.invoke("remote_access_get"));
    if (state.listening.some((l) => l.address === "192.168.1.20" && !l.error))
      break;
    await sleep(250);
  }
  const port = state.port;

  // Pair the phone through the home network address.
  const pairing = await desk.evaluate(() =>
    window.api.invoke("remote_pairing_start"),
  );
  const code = pairing.codes.find((c) => c.address === HOME_ADDRESS);
  if (!code) throw new Error(`no pairing code for ${HOME_ADDRESS}`);

  browser = await chromium.launch();
  const phoneContext = await browser.newContext(PHONE);
  const phone = await phoneContext.newPage();
  await phone.goto(code.url);
  const name = phone.getByLabel("Device name");
  await name.waitFor();
  await name.fill("Pixel");
  await sleep(500);
  await screenshotTo(phone, path.join(assetsDir, "phone-pair.png"), {
    width: 390,
  });
  await phone.getByRole("button", { name: "Pair", exact: true }).click();
  // Watch Later is listed beside the workspace, so the phone asks which to
  // open first.
  await phone.getByRole("button", { name: /^Videos/ }).click();

  // The library, as a list, then as a grid.
  await phone.getByPlaceholder("Search files").waitFor({ timeout: 30_000 });
  await sleep(3000);
  await screenshotTo(phone, path.join(assetsDir, "phone-list.png"), {
    width: 390,
  });
  await phone.getByRole("button", { name: "Grid", exact: true }).click();
  await sleep(2500);
  await screenshotTo(phone, path.join(assetsDir, "phone-grid.png"), {
    width: 390,
  });
  await phone.getByRole("button", { name: "List", exact: true }).click();
  await sleep(1500);

  // The desktop settings, with the paired phone listed.
  await desk.getByTitle("Settings", { exact: true }).click();
  const settings = desk.getByRole("dialog");
  await settings
    .getByRole("tab", { name: "Remote access", exact: true })
    .click();
  await settings
    .getByRole("button", { name: "Open on a paired phone" })
    .click();
  await settings.getByRole("img", { name: /QR code for/ }).waitFor();
  await sleep(1000);
  await screenshotTo(desk, path.join(assetsDir, "remote-settings.png"), {
    width: 1200,
  });

  // On the phone: open a video, seek with the frame preview, swipe on.
  const videos = phone.getByRole("button", { name: /\.mp4|\.webm|\.mkv/ });
  await videos.first().waitFor();
  const rec = await startRecording(phone, path.join(assetsDir, "phone.gif"), {
    width: 390,
    fps: 10,
  });
  await sleep(1200);
  await videos.first().click();
  const seek = phone.getByRole("slider", { name: "Seek" });
  await seek.waitFor();
  await sleep(2500);
  const box = await seek.boundingBox();
  const y = box.y + box.height / 2;
  await phone.mouse.move(box.x + box.width * 0.2, y);
  await phone.mouse.down();
  for (let i = 1; i <= 20; i += 1) {
    await phone.mouse.move(box.x + box.width * (0.2 + i * 0.025), y);
    await sleep(60);
  }
  await sleep(800);
  await phone.mouse.up();
  await sleep(1500);
  await screenshotTo(phone, path.join(assetsDir, "phone-player.png"), {
    width: 390,
  });
  // Swipe the media box to the next file.
  const stage = await phone.locator("[data-stage]").boundingBox();
  const sy = stage.y + stage.height / 2;
  await phone.mouse.move(stage.x + stage.width * 0.85, sy);
  await phone.mouse.down();
  for (let i = 1; i <= 12; i += 1) {
    await phone.mouse.move(stage.x + stage.width * (0.85 - i * 0.06), sy);
    await sleep(25);
  }
  await phone.mouse.up();
  await sleep(2500);
  await phone.getByRole("button", { name: "Back" }).click();
  await sleep(1500);
  await rec.stop();

  // The tablet layout, with the same pairing.
  const tablet = await browser.newContext({
    ...PHONE,
    viewport: { width: 1180, height: 820 },
    userAgent:
      "Mozilla/5.0 (Linux; Android 15; Pixel Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
    storageState: await phoneContext.storageState(),
  });
  const tab = await tablet.newPage();
  await tab.goto(`https://${HOME_ADDRESS}:${port}/`);
  await tab.getByPlaceholder("Search files").first().waitFor();
  await tab.getByRole("button", { name: "Grid", exact: true }).click();
  await sleep(3000);
  await screenshotTo(tab, path.join(assetsDir, "tablet.png"), { width: 1180 });

  // The three phone screens side by side, for the README.
  const strip = path.join(os.tmpdir(), "meguri-remote-strip.png");
  execFileSync(ffmpegPath, [
    "-y",
    ...["phone-list", "phone-player", "phone-grid"].flatMap((n) => [
      "-i",
      path.join(assetsDir, `${n}.png`),
    ]),
    "-filter_complex",
    // Transparent gaps, so the strip sits on the page's own background.
    "[0]format=rgba,pad=iw+24:ih:0:0:color=0x00000000[a];" +
      "[1]format=rgba,pad=iw+24:ih:0:0:color=0x00000000[b];" +
      "[2]format=rgba[c];[a][b][c]hstack=inputs=3",
    "-frames:v",
    "1",
    strip,
  ]);
  fs.copyFileSync(strip, path.join(assetsDir, "remote-phone.png"));
  fs.rmSync(strip, { force: true });
  console.log(`wrote ${path.join(assetsDir, "remote-phone.png")}`);
} finally {
  await browser?.close().catch(() => {});
  await close();
}

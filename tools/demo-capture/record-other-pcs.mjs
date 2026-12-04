/* global window -- used inside page.evaluate(), which runs in the app */
// Capture browsing another PC's libraries (docs/assets/):
//   other-pcs-pair.png    — the host: Settings → Remote access, a code shown
//                           under "Pair another Meguri"
//   other-pcs-add.png     — the other PC: the "Add a PC" dialog, code pasted
//   other-pcs-browse.png  — the other PC: the host's library open, its group
//                           in the rail with its collections and the divider
//   other-pcs-phone.png   — a phone paired with the other PC: the picker, with
//                           the host's group after the other PC's own entries
//   other-pcs-tablet.png  — a tablet paired with the other PC: the host's
//                           videos open from its group in the rail
//   other-pcs-offline.png — the other PC: the screen shown while the host is
//                           off
//
// Two Meguri windows on one machine: the host shares two workspaces (videos
// and pictures from the sample library) and has a collection and Watch Later,
// the other PC has its own (music) and shares everything with its phone, a
// mobile-sized Chromium (Playwright's). Run inside fake-network.sh, so the
// code carries made-up addresses and host name only.
//
//   tools/demo-capture/fake-network.sh xvfb-run -a -s "-screen 0 1920x1200x24" \
//     node tools/demo-capture/record-other-pcs.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";
import {
  assetsDir,
  hideToasts,
  launchApp,
  resolveMediaRoot,
  screenshotTo,
  sleep,
  waitReady,
} from "./lib.mjs";

const HOME_ADDRESS = "192.168.1.20";
const SIZE = { width: 1440, height: 900 };
// Both windows listen in the same namespace: the other PC on a port of its own.
const GUEST_PORT = 47824;
const PHONE = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  userAgent:
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
  // The other PC's own certificate, which a phone accepts once.
  ignoreHTTPSErrors: true,
  locale: "en-US",
};

// Folder names show in the rail, so each library gets a plain one.
const sample = resolveMediaRoot();
const base = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-other-pcs-"));
const folder = (name, from) => {
  const dir = path.join(base, name);
  fs.cpSync(path.join(sample, from), dir, { recursive: true });
  return dir;
};
const videos = folder("Videos", "Animation");
const pictures = folder("Pictures", "Nature");
const music = folder("Music", "Music");

/** A dialog with a margin of the dimmed window around it, at the window's
 *  own scale: shrunk to a guide page's width, the whole window's text is too
 *  small to read. */
async function shootDialog(page, dialog, outPng, pad = 24) {
  const box = await dialog.boundingBox();
  // Electron's windows have no Playwright viewport.
  const view = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  const x = Math.max(0, Math.floor(box.x - pad));
  const y = Math.max(0, Math.floor(box.y - pad));
  await page.screenshot({
    path: outPng,
    clip: {
      x,
      y,
      width: Math.min(view.width - x, Math.ceil(box.width + pad * 2)),
      height: Math.min(view.height - y, Math.ceil(box.height + pad * 2)),
    },
  });
  console.log(`wrote ${outPng}`);
}

/** Turn remote access on with every workspace shared, and wait until it
 *  listens on the made-up home address. */
async function shareAll(page, port) {
  await page.evaluate(
    (p) =>
      window.api.invoke("remote_access_set", {
        enabled: true,
        shareAll: true,
        ...(p ? { port: p } : {}),
      }),
    port,
  );
  for (let i = 0; i < 40; i += 1) {
    const state = await page.evaluate(() =>
      window.api.invoke("remote_access_get"),
    );
    if (state.listening.some((l) => l.address === HOME_ADDRESS && !l.error))
      return state;
    await sleep(250);
  }
  throw new Error(`remote access did not listen on ${HOME_ADDRESS}`);
}

/** Add a workspace without the folder dialog: answer it with `dir`. */
async function addWorkspace(app, page, dir) {
  await app.evaluate(({ dialog }, p) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] });
  }, dir);
  await page.evaluate(() => window.api.invoke("workspace_add"));
}

const host = await launchApp({ mediaRoot: videos, ...SIZE });
let guest;
let browser;
try {
  await waitReady(host.page);
  await addWorkspace(host.app, host.page, pictures);
  await sleep(4000);

  // A collection and Watch Later with files from both workspaces, so the
  // other PC's group shows them above its divider.
  await host.page.evaluate(async () => {
    // A search covers the active workspace: each one in turn, then Videos.
    const { workspaces } = await window.api.invoke("workspaces_list");
    const own = workspaces.filter((w) => w.id !== "__all__");
    const items = [];
    for (const w of own) {
      await window.api.invoke("workspace_switch", { id: w.id });
      const found = await window.api.invoke("files_search", { query: {} });
      items.push(...found.items);
    }
    const first = own.find((w) => w.label === "Videos") ?? own[0];
    await window.api.invoke("workspace_switch", { id: first.id });
    const byName = (name) => items.find((f) => f.relPath.endsWith(name));
    const target = (f) => ({ id: f.id, workspaceId: f.workspaceId });
    const trip = await window.api.invoke("collection_create", {
      name: "Road trip",
    });
    for (const name of ["bbb-10s.mp4", "photo-1.jpg", "photo-6.jpg"]) {
      const f = byName(name);
      if (f)
        await window.api.invoke("collection_add_file", {
          ...target(f),
          collectionId: trip.id,
        });
    }
    const later = byName("sintel-10s.mp4");
    if (later)
      await window.api.invoke("collection_add_file", {
        ...target(later),
        collectionId: "watch-later",
      });
  });

  // Remote access on, both workspaces shared.
  await shareAll(host.page);

  // The host: a code under "Pair another Meguri".
  await host.page.getByTitle("Settings", { exact: true }).click();
  const hostSettings = host.page.getByRole("dialog");
  await hostSettings
    .getByRole("tab", { name: "Remote access", exact: true })
    .click();
  await hostSettings
    .getByRole("button", { name: "Show pairing code", exact: true })
    .click();
  const codeField = hostSettings.getByLabel("Pairing code");
  await codeField.waitFor();
  await codeField.scrollIntoViewIfNeeded();
  await sleep(1000);
  await shootDialog(
    host.page,
    hostSettings,
    path.join(assetsDir, "other-pcs-pair.png"),
  );
  const code = await codeField.inputValue();
  await host.page.keyboard.press("Escape");

  // The other PC: turn on "Connect to other PCs" and add the host.
  guest = await launchApp({ mediaRoot: music, ...SIZE });
  await waitReady(guest.page);
  await guest.page.evaluate(() =>
    window.api.invoke("peers_set_enabled", { enabled: true }),
  );
  await guest.page.getByTitle("Settings", { exact: true }).click();
  const guestSettings = guest.page.getByRole("dialog").first();
  await guestSettings
    .getByRole("tab", { name: "Remote access", exact: true })
    .click();
  await guestSettings
    .getByRole("button", { name: "Add a PC", exact: true })
    .click();
  const add = guest.page.getByRole("dialog", { name: "Add a PC" });
  await add.getByLabel("Pairing code").fill(code);
  const name = add.getByLabel("This PC's name");
  await name.fill("laptop");
  await sleep(1500);
  await shootDialog(guest.page, add, path.join(assetsDir, "other-pcs-add.png"));
  await add.getByRole("button", { name: "Add", exact: true }).click();
  await add.waitFor({ state: "detached", timeout: 30_000 });
  await sleep(1500);
  await guest.page.keyboard.press("Escape");

  // The host's videos, from the rail.
  await guest.page
    .getByRole("button", { name: "Videos", exact: true })
    .last()
    .click();
  await guest.page.getByTestId("media-card").first().waitFor();
  await hideToasts(guest.page);
  await sleep(4000);
  await screenshotTo(guest.page, path.join(assetsDir, "other-pcs-browse.png"), {
    width: 1200,
  });

  // A phone paired with the other PC sees the host through it.
  const guestState = await shareAll(guest.page, GUEST_PORT);
  const pairing = await guest.page.evaluate(() =>
    window.api.invoke("remote_pairing_start"),
  );
  const phoneCode = pairing.codes.find((c) => c.address === HOME_ADDRESS);
  if (!phoneCode) throw new Error(`no pairing code for ${HOME_ADDRESS}`);
  browser = await chromium.launch();
  const phoneContext = await browser.newContext(PHONE);
  const phone = await phoneContext.newPage();
  await phone.goto(phoneCode.url);
  const deviceName = phone.getByLabel("Device name");
  await deviceName.waitFor();
  await deviceName.fill("Pixel");
  await phone.getByRole("button", { name: "Pair", exact: true }).click();
  await phone
    .getByRole("heading", { name: "Choose a workspace" })
    .waitFor({ timeout: 30_000 });
  await phone.getByRole("heading", { name: /studio-pc/ }).waitFor();
  await sleep(1500);
  await screenshotTo(phone, path.join(assetsDir, "other-pcs-phone.png"), {
    width: 390,
  });

  // A tablet with the same pairing: the host's videos from its rail group.
  const tablet = await browser.newContext({
    ...PHONE,
    viewport: { width: 1180, height: 820 },
    userAgent:
      "Mozilla/5.0 (Linux; Android 15; Pixel Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
    storageState: await phoneContext.storageState(),
  });
  const tab = await tablet.newPage();
  await tab.goto(`https://${HOME_ADDRESS}:${guestState.port}/`);
  await tab.getByPlaceholder("Search files").first().waitFor();
  await tab.getByRole("button", { name: "Videos", exact: true }).click();
  await tab.getByRole("button", { name: /\.mp4/ }).first().waitFor();
  await tab.getByRole("button", { name: "Grid", exact: true }).click();
  await sleep(3000);
  await screenshotTo(tab, path.join(assetsDir, "other-pcs-tablet.png"), {
    width: 1180,
  });
  await browser.close();
  browser = undefined;

  // The host goes away: the offline screen replaces its library.
  await host.close();
  const peers = await guest.page.evaluate(() => window.api.invoke("peers_get"));
  await guest.page.evaluate(
    (id) => window.api.invoke("peer_check", { id }),
    peers.peers[0].id,
  );
  await guest.page.getByText(/^Can't connect to /).waitFor({ timeout: 30_000 });
  await sleep(1500);
  await screenshotTo(
    guest.page,
    path.join(assetsDir, "other-pcs-offline.png"),
    { width: 1200 },
  );
} finally {
  await browser?.close().catch(() => {});
  await guest?.close();
  await host.close();
  fs.rmSync(base, { recursive: true, force: true });
}

// Scene 4: a second PC ("laptop") and a phone opening the main PC's library.
// Both are played on this machine: a second Meguri window and a phone-sized
// Chromium. Sharing and both pairings happen before the recording starts, so
// no code is ever on screen.
/* global window -- used inside page.evaluate() */
import { createRequire } from "node:module";
import path from "node:path";
import { hideToasts, repoRoot, sleep, waitReady } from "../lib.mjs";
import {
  TRAVEL,
  VIDEOS,
  emptyProfile,
  launch,
  preparedProfile,
  record,
  scene,
} from "./session.mjs";

const { chromium } = createRequire(path.join(repoRoot, "package.json"))(
  "@playwright/test",
);
// The made-up home network of ../fake-network.sh.
const HOST_ADDRESS = "192.168.1.20";
const ROAD_TRIP = [
  "steam train.mp4",
  "white village.jpg",
  "lagoon.mp4",
  "headland.jpg",
];
const prefs = { petVisible: false, resumePlayback: false };

async function makeCollection(page) {
  await page.evaluate(async (files) => {
    const { items } = await window.api.invoke("files_search", { query: {} });
    const { id: collectionId } = await window.api.invoke("collection_create", {
      name: "Road trip",
    });
    for (const file of files) {
      const { id, workspaceId } = items.find((f) => f.relPath.endsWith(file));
      await window.api.invoke("collection_add_file", {
        id,
        workspaceId,
        collectionId,
      });
    }
    // Creating a collection opens it; go back to the whole library.
    const { workspaces } = await window.api.invoke("workspaces_list");
    const { id } = workspaces.find((w) => w.label === "Videos");
    await window.api.invoke("workspace_switch", { id });
  }, ROAD_TRIP);
}

async function share(page) {
  await page.evaluate(() =>
    window.api.invoke("remote_access_set", { enabled: true, shareAll: true }),
  );
  for (let i = 0; i < 60; i++) {
    const { listening } = await page.evaluate(() =>
      window.api.invoke("remote_access_get"),
    );
    if (listening.some((l) => l.address === HOST_ADDRESS && !l.error)) return;
    await sleep(250);
  }
  throw new Error("Remote access is not listening on the made-up network.");
}

async function pairLaptop(host, laptop) {
  const code = await host.evaluate(async () => {
    const { code } = await window.api.invoke("remote_peer_code_start");
    return code;
  });
  await laptop.evaluate(async (code) => {
    await window.api.invoke("peers_set_enabled", { enabled: true });
    await window.api.invoke("peer_add", { code, thisName: "laptop" });
  }, code);
}

async function recordLaptop(page) {
  const r = await record(page, "laptop");
  await r.move(700, 480, 100);
  await sleep(1800);
  await r.click(
    page.getByRole("button", { name: "Videos", exact: true }).last(),
  );
  await page.getByText("bunny wakes up").first().waitFor();
  await hideToasts(page);
  await sleep(2200);
  await r.move(700, 430, 500);
  await r.wheel(520, 1500);
  await sleep(500);
  await r.click(
    page
      .getByTestId("media-card")
      .filter({ hasText: "squirrel trouble" })
      .locator("img")
      .first(),
  );
  await sleep(4500);
  await r.stop();
}

async function openPhone(browser, host) {
  const { codes } = await host.evaluate(() =>
    window.api.invoke("remote_pairing_start"),
  );
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    ignoreHTTPSErrors: true,
    locale: "en-US",
    userAgent:
      "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
  });
  const phone = await context.newPage();
  await phone.goto(codes.find((c) => c.address === HOST_ADDRESS).url);
  await phone.getByLabel("Device name").fill("Pixel");
  await phone.getByRole("button", { name: "Pair", exact: true }).click();
  await phone
    .getByRole("heading", { name: "Choose a workspace" })
    .waitFor({ timeout: 30_000 });
  await sleep(1200);
  return phone;
}

/** Records the phone and the main PC together: a favorite shows up on both. */
async function recordPhone(phone, host) {
  const button = (name) => phone.getByRole("button", { name, exact: true });
  await host.mouse.move(1270, 715);
  await sleep(300);
  const r = await record(phone, "phone", { width: 390, height: 844 });
  const hostRecording = await record(host, "host");
  await sleep(1300);
  await r.click(phone.getByRole("button", { name: /^Videos/ }));
  await phone.getByPlaceholder("Search files").waitFor();
  await sleep(900);
  await r.click(button("Grid"));
  await sleep(1400);
  await r.move(195, 600, 200);
  await r.wheel(350, 1200);
  await sleep(500);
  r.mark("open");
  await r.click(
    phone.getByRole("button", { name: /butterfly meadow/ }).first(),
  );
  await sleep(900);
  await r.click(button("Play").first());
  await sleep(3000);
  await r.click(phone.getByRole("button", { name: /^Go to/ }).nth(2));
  await sleep(1800);
  r.mark("favorite");
  await r.click(phone.getByRole("button", { name: /favorite/i }).first());
  await sleep(3000);
  await r.stop();
  await hostRecording.stop();
}

const host = await launch({
  profile: preparedProfile(),
  root: VIDEOS,
  prefs,
});
let laptop;
let browser;
try {
  await scene("devices-host", host.page, async () => {
    await makeCollection(host.page);
    await share(host.page);
  });
  laptop = await launch({
    profile: emptyProfile("laptop"),
    root: TRAVEL,
    prefs,
    theme: "solarized-light",
  });
  await scene("devices-laptop", laptop.page, async () => {
    await pairLaptop(host.page, laptop.page);
    await laptop.page.reload();
    await waitReady(laptop.page);
    await host.page.reload();
    await waitReady(host.page);
    await recordLaptop(laptop.page);
  });
  browser = await chromium.launch({ args: ["--no-sandbox"] });
  const phone = await openPhone(browser, host.page);
  await scene("devices-phone", phone, () => recordPhone(phone, host.page));
} finally {
  await browser?.close();
  await host.page
    .evaluate(() => window.api.invoke("remote_access_set", { enabled: false }))
    .catch(() => {});
  await laptop?.close();
  await host.close();
}

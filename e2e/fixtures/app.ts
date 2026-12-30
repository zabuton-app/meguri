import {
  _electron,
  test as base,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  profileArg,
  skipFirstLaunchTour,
  waitForIndexedMedia,
  waitForRenderer,
} from "./helpers";
import {
  electronLaunchOptions,
  mainScript,
} from "../../scripts/electron-launch.cjs";

const mediaRoot = path.join(process.cwd(), "e2e/fixtures/media");

/** Where the app under test looks for Codex's files, its pets among them. */
export function codexHome(userDataDir: string): string {
  return path.join(userDataDir, "codex-home");
}

export interface MeguriFixtures {
  /** The launched app's profile (<userData>). */
  userDataDir: string;
  app: ElectronApplication;
  /** The window as a brand-new user sees it, first-launch tour included. */
  firstLaunchWindow: Page;
  /** The window with the first-launch tour already seen. */
  window: Page;
  /** Same window after the fixture media appears in the list. */
  ready: Page;
}

export const test = base.extend<MeguriFixtures>({
  userDataDir: async ({}, use) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meguri-e2e-"));
    await use(dir);
    fs.rmSync(dir, { recursive: true, force: true });
  },
  app: async ({ userDataDir }, use) => {
    if (!fs.existsSync(mainScript)) {
      throw new Error(
        "Built main script not found. Run `npm run build` before E2E tests.",
      );
    }

    const app = await _electron.launch(
      electronLaunchOptions({
        args: [profileArg(userDataDir)],
        env: {
          MEGURI_DISABLE_TRAY: "1",
          MEGURI_ROOT: mediaRoot,
          CODEX_HOME: codexHome(userDataDir),
        },
      }),
    );

    try {
      await use(app);
    } finally {
      await app.close();
    }
  },
  firstLaunchWindow: async ({ app }, use) => {
    const window = await app.firstWindow();
    await waitForRenderer(window);
    await use(window);
  },
  window: async ({ app }, use) => {
    const window = await app.firstWindow();
    await skipFirstLaunchTour(window);
    await use(window);
  },
  ready: async ({ window }, use) => {
    await waitForIndexedMedia(window);
    await use(window);
  },
});

export { expect } from "@playwright/test";

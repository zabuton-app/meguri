// Electron main process. App lifecycle, window and tray, local servers, and
// the auto scan. IPC handlers live under electron/ipc/ (see registerIpc).
// Nothing runs on import: an entry point (electron/main.ts for Meguri) calls
// startApp() with the app's identity.
import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  Menu,
  nativeImage,
  powerMonitor,
  safeStorage,
  session,
  shell,
  Tray,
} from "electron";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DEFAULT_LOGO, loadAutoTag, loadConfig } from "./core/appConfig.js";
import { startCrashReports } from "./core/crashReports.js";
import { installChannel } from "./core/installChannel.js";
import log, { setupLogger } from "./core/logger.js";
import { withTimeout } from "./core/concurrency.js";
import {
  DISPOSE_TIMEOUT_MS,
  QueryWorkerClient,
} from "./core/queryWorkerClient.js";
import { findPetSheet, petRoots } from "./core/codexPets.js";
import { startServer } from "./core/server.js";
import {
  checkForUpdates,
  isAutoCheckEnabled,
  configureUpdater,
  updateDownloadUrl,
  type UpdateRepo,
} from "./core/updater.js";
import {
  scheduleUpdateChecks,
  type UpdateChecks,
} from "./core/updateSchedule.js";
import {
  needsWaylandVideoWorkaround,
  WAYLAND_VIDEO_WORKAROUND_SWITCH,
} from "./core/waylandVideoWorkaround.js";
import { Workspaces } from "./core/workspaces.js";
import {
  backupLibraryNow,
  isLibraryLost,
  maintainLibrary,
  newestBackupTime,
} from "./core/libraryBackup.js";
import { baseDataDir, libraryBackupDir, libraryDbPath } from "./core/paths.js";
import { isFile, openedFileFromArgv } from "./core/openedFile.js";
import { PositionWriter } from "./core/positionWriter.js";
import { loadOrCreateCert } from "./remote/cert.js";
import { addDevice, touchDevice } from "./remote/config.js";
import { PairingCodes } from "./remote/pairing.js";
import { RemoteServer } from "./remote/server.js";
import { withBadge } from "./trayBadge.js";
import { execTailscale, findTailscale } from "./remote/tailscale.js";
import { TailscaleCert } from "./remote/tailscaleCert.js";
import { createRemoteThemeStore, readRemoteCss } from "./remote/theme.js";
import { createRemotePlayback } from "./remote/playback.js";
import { loadStaticFiles } from "./remote/static.js";
import { registerIpc, type IpcContext } from "./ipc/index.js";
import { forwardWindowState, titleBarOptions } from "./ipc/window.js";
import {
  handleExtraFor,
  installPeerRouter,
  type HandleExtra,
} from "./core/ipcHandler.js";
import { ScanManager } from "./scanManager.js";
import { AutoTagWorkerClient } from "./core/autoTagDeriver.js";
import { WorkspacePasses } from "./core/workspacePasses.js";
import { CommandJobs } from "./core/commands/jobs.js";
import { CommandRegistry } from "./core/commands/registry.js";
import { COMMANDS_FILE } from "./core/commands/userCommands.js";
import { FFMPEG, FFPROBE } from "./core/ffmpeg-paths.js";
import { coreById, ensureFileInsideRoot } from "./ipc/helpers.js";
import { listeningAddresses } from "./ipc/remoteAccess.js";
import { peerViews, sharesWorkspace } from "./ipc/peers.js";
import { sharedPeers } from "./remote/peerShare.js";
import { peerClients } from "./peers/client.js";
import { patchPeer } from "./peers/config.js";
import { relayPeerMedia } from "./peers/media.js";
import { PeerMonitor } from "./peers/monitor.js";
import { createPeerRouter } from "./peers/router.js";
import { electronTokenCipher } from "./peers/tokenCipher.js";
import {
  WATCH_LATER_ID,
  parseRemoteWorkspaceId,
} from "../shared/workspaceIds.js";
import { mediaFileOf } from "./core/tags.js";
import { isAppUrl, setRendererIndex } from "./core/appUrl.js";
import { restrictPermissions } from "./core/permissions.js";
import {
  APP_GLYPH_ARG,
  APP_NAME_ARG,
  MEDIA_ORIGIN_ARG,
  STARTUP_ORIGIN_ARG,
  extraChannelArgs,
  type ExtraChannels,
} from "../shared/ipc/channelNames.js";
import type { Kind } from "./core/types.js";
import type {
  LibraryMergeFailure,
  LibraryMergeProgress,
  LogoId,
} from "../shared/ipc/schema.js";
import {
  STARTUP_MARK_PREFIX,
  formatStartupLine,
  startupMarks,
} from "../shared/startupTiming.js";

/** What sets one app apart from another built on this main process. */
/**
 * An app's bitmaps for each logo variant: PNG, base64 without the data URL
 * prefix.
 */
export interface LogoImages {
  /** 32px: the tray icon and the drag icon. */
  tray: Record<LogoId, string>;
  /** 256px: the window / dock icon and the logo shown inside the app. */
  app: Record<LogoId, string>;
}

export interface AppOptions {
  /**
   * App name, as Electron reports it. It does not move userData: that is
   * <appData>/ plus the top-level `productName` (else `name`) of the app's own
   * package.json, so an app with its own package.json gets its own data.
   */
  name: string;
  /**
   * The app's one-character mark, shown where the renderer names the app
   * briefly (the About section).
   */
  glyph: string;
  /** Custom URL scheme, without "://". */
  urlScheme: string;
  /** GitHub repository the update check looks at. */
  updateRepo: UpdateRepo;
  /**
   * The crash report issue form in `updateRepo`, as its file name under
   * `.github/ISSUE_TEMPLATE/` ("crash_report.yml"). A crash report's "Report
   * on GitHub" opens it with the version, OS and install channel filled in;
   * leave it out for an app whose repository has no such form, and reports
   * can only be copied.
   */
  crashReportForm?: string;
  /**
   * Microsoft Store product ID. Store installs are sent to its product page
   * for updates; leave it out for an app that is not on the Store.
   */
  msStoreProductId?: string;
  /**
   * Whether commands may start programs outside the app (default true). A
   * build that cannot (one packaged in a sandbox) sets false, and only the
   * commands that run the bundled ffmpeg or ffprobe can run.
   */
  externalCommandPrograms?: boolean;
  /**
   * Prefix of the environment variables the main process reads, without the
   * trailing "_": `<prefix>_ROOT` (initial scan root), `<prefix>_DISABLE_TRAY`
   * and, in development, `<prefix>_UPDATE_REPO`. Each app has its own so one
   * app's exported variables do not reach another.
   */
  envPrefix: string;
  /**
   * The app's logo in each of the three variants the user picks from in
   * Settings: the tray, the window / dock icon and the logo inside the app.
   */
  logos: LogoImages;
  /**
   * The app's own main-process setup, run once right after Meguri's IPC
   * handlers are registered and before the tray and window appear. It gets the
   * same `IpcContext` those handlers use, so it can register handlers with
   * `handle()` and read the workspaces, the query worker and the media
   * server's base URL and token. `handle()` only takes channels declared in
   * `shared/ipc/`; the preload lets those through, plus `extraChannels`, whose
   * invoke channels get their handlers through `ctx.handleExtra()`.
   * Nothing is on screen until it settles, so it should return quickly and
   * leave long work running in the background. A throw (or rejection) fails
   * startup like any other startup error.
   *
   * There is no quit hook. Work that writes to the workspaces, here or later,
   * goes through `ctx.passes.forEachWorkspace()` (or `ctx.scans`), which every
   * quit path aborts before the databases close. An `app.on("before-quit")`
   * listener is not enough: it runs after Meguri's teardown on macOS and on an
   * OS shutdown, and not at all on a Windows log-off.
   */
  setup?: (ctx: SetupContext) => void | Promise<void>;
  /**
   * The app's own channels, added to the preload's whitelist so the renderer
   * can invoke them (`invoke`) or subscribe to them (`events`). Only main
   * passes them, so the renderer still cannot add a channel. A name must not
   * be empty or hold a comma.
   */
  extraChannels?: ExtraChannels;
}

// For an app's `setup`: what Meguri's own handler groups are built from.
export type { IpcContext, HandleExtra };
export { handle } from "./core/ipcHandler.js";

/** What an app's `setup` gets: Meguri's IpcContext, plus `handleExtra`. */
export interface SetupContext extends IpcContext {
  /** Registers the handler for a channel in `extraChannels.invoke`. */
  handleExtra: HandleExtra;
}

/** Start the app. Call once, from the entry point, before anything else runs. */
export function startApp(options: AppOptions): void {
  // Startup timing (#558): the time until here is loading the main script.
  markStartup("script");
  // userData follows the app name at the moment it is first resolved, so
  // resolve and pin it before anything can rename the app: it stays
  // <appData>/ plus package.json's name (~/.config/meguri for Meguri) and no
  // longer depends on where app.setName() is called.
  app.setPath("userData", app.getPath("userData"));
  configureUpdater({
    repo: options.updateRepo,
    msStoreProductId: options.msStoreProductId,
    envPrefix: options.envPrefix,
  });

  // Set up logging before anything else so early failures land in the log file.
  setupLogger();

  // Checked up front so a bad name fails startup, not the first window.
  const extraChannels = options.extraChannels ?? { invoke: [], events: [] };
  const extraArgs = extraChannelArgs(extraChannels);

  // Chromium reads its switches at start-up, so this has to run before `ready`.
  if (
    needsWaylandVideoWorkaround(
      process.platform,
      app.commandLine.getSwitchValue("ozone-platform"),
    )
  ) {
    app.commandLine.appendSwitch(WAYLAND_VIDEO_WORKAROUND_SWITCH);
  }

  // In CJS output, __dirname exists globally (out/main/).
  const rendererIndex = path.join(__dirname, "../renderer/index.html");
  setRendererIndex(rendererIndex, { allowDevServer: !app.isPackaged });

  app.setName(options.name);

  // Only one running instance. Multiple processes would race on the same
  // SQLite WAL under userData/roots/<hash>/db.sqlite and confuse the user
  // (the app is tray-resident, so it's easy to launch twice by accident).
  // Before anything opens the library: a second instance must not check,
  // copy or put back the one the first is using.
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    process.exit(0);
  }

  // Crash reports (#544). After the lock, so a second instance cannot take the
  // marker of the one running, and before anything else: a native crash in
  // what follows (opening the library) is one to report. Off in development,
  // where a restart kills the app, unless <prefix>_CRASH_REPORTS=1.
  const crash = startCrashReports({
    enabled:
      app.isPackaged ||
      process.env[`${options.envPrefix}_CRASH_REPORTS`] === "1",
    appName: options.name,
    run: {
      version: app.getVersion(),
      electron: process.versions.electron ?? "",
      platform: process.platform,
      osRelease: os.release(),
      arch: process.arch,
      channel: installChannel({
        isPackaged: app.isPackaged,
        platform: process.platform,
        windowsStore: process.windowsStore === true,
        execPath: process.execPath,
        env: process.env,
      }),
    },
  });
  const crashSession = crash.session;

  // Before anything reads the settings (Workspaces), which live in the
  // library, or a workspace opens it: put a copy back if it is damaged, and
  // keep the copies current otherwise.
  /** When the library copy put back at startup was taken (libraryBackup.ts). */
  const libraryRestoredFrom = maintainLibrary(
    libraryDbPath(),
    libraryBackupDir(),
  );
  // Still gone though copies of it exist: putting one back failed (a full
  // disk, say). Reading the settings or opening a workspace now would start an
  // empty library in its place, with every workspace's metadata out of sight
  // and the copies aged out by empty ones. Stop before that, and leave the
  // copies as they are. The dialog waits for `ready`: before it, Linux only
  // prints it to stderr.
  if (isLibraryLost(libraryDbPath(), libraryBackupDir())) {
    log.error("the library is missing and no copy of it could be put back");
    void app.whenReady().then(() => {
      dialog.showErrorBox(
        options.name,
        `Your library (${libraryDbPath()}) is missing, and ${options.name} could not put back a copy of it from ${libraryBackupDir()}.\n\n${options.name} will quit without opening it, so the copies stay as they are. Free some disk space and start ${options.name} again, or copy the newest file in that folder to the library's place yourself. It also holds your workspaces, collections and settings. To start over with an empty library instead, move that folder somewhere else first.`,
      );
      // Quitting on purpose: not a run to report at the next launch.
      crashSession.end();
      app.exit(1);
    });
    return;
  }

  const ws = new Workspaces();
  // Heavy read-only list/search queries run on a worker thread so a slow query
  // can't stall the main event loop (UI, IPC, media serving). Writes stay here.
  const queryClient = new QueryWorkerClient(
    path.join(__dirname, "queryWorker.js"),
  );
  // Playback positions reported by the renderer, held briefly so bursts collapse
  // into one write per file (see positionWriter.ts).
  const positions = new PositionWriter((e) =>
    log.warn("saving a playback position failed:", e),
  );
  let mediaPort = 0;
  /** The media server's origin, or null until it has started. */
  const mediaOrigin = (): string | null =>
    mediaPort ? `http://127.0.0.1:${mediaPort}` : null;
  const mediaToken = randomBytes(32).toString("base64url");
  // Separate from mediaToken: control.json is read by a shell handler, so a leak
  // of this token should raise the window at most, never open the media server.
  const controlToken = randomBytes(32).toString("base64url");
  const MEDIA_TOKEN_HEADER = "X-Api-Token";
  let mainWindow: BrowserWindow | null = null;
  // Startup threw before it made the first window (see showWindow).
  let startupFailed = false;
  let tray: Tray | null = null;
  // Remote access enabled and listening: the tray shows it (#815).
  let remoteOn = false;
  // Quit lifecycle. "disposing" = async teardown in flight (see before-quit),
  // "done" = teardown finished (or skipped) and the quit may proceed. Any
  // non-idle phase means a window close must really close instead of hiding
  // to the tray, no new scans may start, and no crash recovery runs.
  let quitPhase: "idle" | "disposing" | "done" = "idle";
  const isQuitting = (): boolean => quitPhase !== "idle";
  let mediaServer: http.Server | null = null;
  let remote: RemoteServer | null = null;
  // Checks the other PCs this one connects to; made once the app is ready.
  let peerMonitor: PeerMonitor | null = null;
  let controlServer: http.Server | null = null;
  let relaunchAfterQuit = false;

  // Custom URL scheme (meguri://): opening a meguri:// URL while the app is
  // tray-resident brings the window to the front.
  // - Linux: the .desktop file's MimeType (x-scheme-handler/meguri) makes the OS
  //   spawn a second instance whose argv carries the URL; the single-instance
  //   lock routes it to "second-instance" below.
  // - Windows: setAsDefaultProtocolClient registers the scheme in the registry
  //   (electron-builder's `protocols` covers installed builds).
  // - macOS: delivered as "open-url" instead of a second instance.
  const URL_SCHEME = options.urlScheme;

  // A file the OS asked to open ("Open with", #634), kept until the renderer
  // takes it (opened_file_take) rather than sent: at a cold start, an event
  // sent when the page loads can still arrive before the renderer listens.
  let openedFile: string | null = null;
  /** Launch arguments that are not the user's (see ArgvContext). */
  const appArgs = process.defaultApp ? 1 : 0;

  /**
   * Keep `file` for the renderer and tell it one is there. Of several files
   * opened together (macOS sends one open-file each), the first is kept: a
   * file not taken yet is not replaced.
   */
  function receiveOpenedFile(file: string): void {
    log.info("[open-file] a file was opened from the OS");
    openedFile ??= file;
    emit("file:opened", undefined);
  }

  app.on("second-instance", (_e, argv, workingDirectory) => {
    const url = argv.find((a) => a.startsWith(`${URL_SCHEME}://`));
    if (url) log.info("[url-scheme] received:", url);
    if (isQuitting()) {
      requestRelaunch();
      return;
    }
    const file = openedFileFromArgv(argv, {
      cwd: workingDirectory,
      appArgs,
      urlScheme: URL_SCHEME,
    });
    if (file) receiveOpenedFile(file);
    showWindow();
  });

  /**
   * The user asked for the window while this instance is tearing down (the
   * single-instance lock made any new process exit at once). Don't swallow the
   * request: come back as a fresh process once the quit completes. Evaluated
   * in will-quit so a request landing after finalizeQuit() still counts.
   */
  function requestRelaunch(): void {
    if (!relaunchAfterQuit) {
      log.info("launch requested during quit; relaunching after teardown");
    }
    relaunchAfterQuit = true;
  }
  app.on("will-quit", () => {
    crashSession.end();
    if (!relaunchAfterQuit) return;
    relaunchAfterQuit = false;
    app.relaunch();
  });

  if (process.defaultApp) {
    // Dev mode (electron launched with an app path): register with explicit args
    // so the OS can route the URL back to this exact invocation.
    const appArg = process.argv[1];
    if (appArg) {
      app.setAsDefaultProtocolClient(URL_SCHEME, process.execPath, [
        path.resolve(appArg),
      ]);
    }
  } else {
    app.setAsDefaultProtocolClient(URL_SCHEME);
  }
  app.on("open-url", (e, url) => {
    e.preventDefault();
    log.info("[url-scheme] received:", url);
    if (isQuitting()) requestRelaunch();
    else showWindow();
  });
  // macOS hands files over as open-file, the first one possibly before
  // `ready`; showWindow() waits for startup's window then.
  app.on("open-file", (e, file) => {
    e.preventDefault();
    if (isQuitting()) {
      requestRelaunch();
      return;
    }
    if (isFile(file)) receiveOpenedFile(file);
    showWindow();
  });
  {
    const file = openedFileFromArgv(process.argv, {
      cwd: process.cwd(),
      appArgs,
      urlScheme: URL_SCHEME,
    });
    if (file) receiveOpenedFile(file);
  }

  // Fast-path control endpoint. Relaying meguri:// through a second Electron
  // instance costs a full AppImage mount + Chromium boot (~1s) just to pass
  // argv. Instead, a tiny local HTTP server accepts "show" requests so a shell
  // handler (see scripts/install-local.mjs) can raise the window in ~10ms.
  // Port and token are published to <userData>/control.json (0600); the token
  // is per-launch random and only good for this endpoint, and the file is
  // removed on quit so a handler hitting a stale file just falls back to
  // launching the app.
  function controlFilePath(): string {
    return path.join(app.getPath("userData"), "control.json");
  }

  function startControlServer(): Promise<http.Server | null> {
    return new Promise((resolve) => {
      const server = http.createServer((req, res) => {
        const header = req.headers[MEDIA_TOKEN_HEADER.toLowerCase()];
        const token = Array.isArray(header) ? header[0] : header;
        if (token !== controlToken) {
          res.statusCode = 403;
          res.end();
          return;
        }
        const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
        if (pathname === "/show") {
          log.info("[control] show requested");
          if (isQuitting()) requestRelaunch();
          else showWindow();
          res.statusCode = 204;
          res.end();
          return;
        }
        res.statusCode = 404;
        res.end();
      });
      server.on("error", (e) => {
        log.warn("[control] server error (fast-path disabled):", e);
        resolve(null);
      });
      server.listen(0, "127.0.0.1", () => {
        const { port } = server.address() as AddressInfo;
        try {
          // rm + write so the 0600 mode applies even if a stale file exists.
          fs.rmSync(controlFilePath(), { force: true });
          fs.writeFileSync(
            controlFilePath(),
            JSON.stringify({ port, token: controlToken }),
            { mode: 0o600 },
          );
          log.info(`[control] listening on http://127.0.0.1:${port}`);
        } catch (e) {
          log.warn("[control] failed to write control file:", e);
        }
        resolve(server);
      });
    });
  }

  // Renderer crash recovery. A crashed renderer (OOM, a decoder fault, ...)
  // otherwise leaves the tray-resident app with a blank window until the user
  // quits and relaunches. Reload the main window instead — with a growing
  // delay, so an OOM'd renderer isn't rebuilt before the OS has reclaimed its
  // memory — and bounded per minute so a renderer that dies on every load
  // cannot spin forever; past the bound the user is asked instead. Safe to
  // call from this event since Electron 42.4 (it fires after teardown).
  const RENDERER_RELOAD_WINDOW_MS = 60_000;
  // Delay before the n-th reload within the window; its length is the bound.
  const RENDERER_RELOAD_BACKOFF_MS = [0, 2_000, 5_000];
  let rendererReloadTimes: number[] = [];
  /** Background update checks, once started (scheduleBackgroundUpdateChecks). */
  let updateChecks: UpdateChecks | null = null;

  app.on("render-process-gone", (_e, wc, details) => {
    log.error("renderer process gone:", details);
    if (details.reason === "clean-exit" || details.reason === "killed") return;
    // Reported at the next launch even if the reload below recovers it.
    crashSession.recordChildCrash({
      process: "renderer",
      reason: `${details.reason} (exit code ${details.exitCode})`,
      at: Date.now(),
    });
    if (isQuitting() || !mainWindow || mainWindow.isDestroyed()) return;
    if (wc !== mainWindow.webContents) return;
    // A renderer that could not even launch, or that failed Chromium's code
    // integrity check (a DLL injected into the renderer, a tampered binary),
    // is not something to paper over with a reload: surface it instead.
    if (
      details.reason === "launch-failed" ||
      details.reason === "integrity-failure"
    ) {
      void offerRendererRecovery(details.reason);
      return;
    }
    const now = Date.now();
    rendererReloadTimes = rendererReloadTimes.filter(
      (t) => now - t < RENDERER_RELOAD_WINDOW_MS,
    );
    const attempt = rendererReloadTimes.length;
    if (attempt >= RENDERER_RELOAD_BACKOFF_MS.length) {
      log.error(
        `renderer crashed again after ${attempt} reloads within ${RENDERER_RELOAD_WINDOW_MS / 1000}s; asking the user`,
      );
      void offerRendererRecovery(details.reason);
      return;
    }
    rendererReloadTimes.push(now);
    const delay = RENDERER_RELOAD_BACKOFF_MS[attempt] ?? 0;
    log.warn(
      `reloading the main window after a renderer crash (in ${delay}ms)`,
    );
    setTimeout(() => {
      if (isQuitting() || !mainWindow || mainWindow.isDestroyed()) return;
      reloadRenderer(mainWindow);
    }, delay).unref();
  });

  /**
   * Reload the renderer. Plain reload() would replay whatever URL is current;
   * anything that isn't the bundled app (should the navigation guards ever be
   * bypassed) is replaced by the app entry instead of being revived.
   */
  function reloadRenderer(win: BrowserWindow): void {
    if (isAppUrl(win.webContents.getURL())) win.webContents.reload();
    else loadRenderer(win);
  }

  /** Crash-loop / integrity fallback: let the user choose instead of a blank window. */
  async function offerRendererRecovery(reason: string): Promise<void> {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: "error",
      title: options.name,
      message: "The window stopped responding and could not be recovered.",
      detail: `Reason: ${reason}. You can try reloading it, or quit ${options.name}.`,
      buttons: ["Reload", "Quit"],
      defaultId: 0,
      cancelId: 0,
    });
    if (isQuitting() || !mainWindow || mainWindow.isDestroyed()) return;
    if (response === 1) {
      app.quit();
      return;
    }
    rendererReloadTimes = []; // the user asked; give it a fresh budget
    reloadRenderer(mainWindow);
  }
  app.on("child-process-gone", (_e, details) => {
    log.error("child process gone:", details);
    if (details.reason === "clean-exit" || details.reason === "killed") return;
    crashSession.recordChildCrash({
      process: details.name
        ? `${details.type} (${details.name})`
        : details.type,
      reason: `${details.reason} (exit code ${details.exitCode})`,
      at: Date.now(),
    });
  });

  // Restrict in-window navigation to the app (see isAppUrl). Other http(s) URLs
  // open in the OS browser; anything else is dropped. setWindowOpenHandler is also
  // applied here so a future BrowserWindow inherits it.
  app.on("web-contents-created", (_e, contents) => {
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    contents.on("will-navigate", (event, url) => {
      if (isAppUrl(url)) return;
      event.preventDefault();
      try {
        const u = new URL(url);
        if (u.protocol === "http:" || u.protocol === "https:") {
          void shell.openExternal(url);
        }
      } catch {
        /* drop */
      }
    });
  });

  function isDevMode(): boolean {
    return !app.isPackaged;
  }

  function isTrayEnabled(): boolean {
    return process.env[`${options.envPrefix}_DISABLE_TRAY`] !== "1";
  }

  /** Get only the root explicitly specified via CLI/env var (does not fall back to cwd). */
  function resolveCliRoot(): string | null {
    const envRoot = process.env[`${options.envPrefix}_ROOT`];
    if (envRoot) return envRoot;
    const appPath = app.getAppPath();
    const args = process.argv
      .slice(1)
      .filter(
        (a) => !a.startsWith("-") && a !== "." && path.resolve(a) !== appPath,
      );
    for (const a of args.reverse()) {
      try {
        if (fs.statSync(a).isDirectory()) return path.resolve(a);
      } catch {
        /* skip */
      }
    }
    return null;
  }

  function emit(channel: string, payload: unknown): void {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send(channel, payload);
  }

  // What the window plays, for paired phones to show and control (#851).
  const remotePlayback = createRemotePlayback({
    emit: (event) => emit("remote:playback-command", event),
    reveal: revealForPlayback,
  });

  // Scans are orchestrated by ScanManager (electron/scanManager.ts); main only
  // starts the initial one and aborts them all on quit.
  const autoTagWorker = new AutoTagWorkerClient(
    path.join(__dirname, "autoTagWorker.js"),
  );
  const passes = new WorkspacePasses();
  const externalCommandPrograms = options.externalCommandPrograms ?? true;
  const commandRegistry = new CommandRegistry(
    path.join(baseDataDir(), COMMANDS_FILE),
    { externalPrograms: externalCommandPrograms },
  );
  const commands = new CommandJobs({
    command: (id) => commandRegistry.get(id),
    describe: ({ workspaceId, fileId }) => {
      const core = ws.byId(workspaceId);
      const file = core ? mediaFileOf(core.db, fileId) : null;
      return file
        ? {
            kind: file.kind as Kind,
            name: path.basename(file.absPath),
            duration: file.duration,
          }
        : null;
    },
    resolvePath: ({ workspaceId, fileId }) =>
      ensureFileInsideRoot(coreById(ws, workspaceId), fileId),
    bundledPath: (program) => (program === "{ffmpeg}" ? FFMPEG : FFPROBE),
    externalPrograms: externalCommandPrograms,
    onChange: (jobs) => emit("command:jobs", jobs),
  });
  const scans = new ScanManager({
    ws,
    queryClient,
    emit,
    isQuitting,
    autoTag: loadAutoTag,
    deriveAutoTags: autoTagWorker.derive,
    exclusions: () => loadConfig().scanExclusions,
  });

  function trayImage(logo: LogoId): Electron.NativeImage {
    const img = nativeImage.createFromDataURL(
      `data:image/png;base64,${options.logos.tray[logo]}`,
    );
    return remoteOn ? withBadge(img) : img;
  }

  function windowImage(logo: LogoId): Electron.NativeImage {
    return nativeImage.createFromDataURL(
      `data:image/png;base64,${options.logos.app[logo]}`,
    );
  }

  /**
   * Re-apply the logo variant to the live tray and window/dock icons.
   *
   * Live switches always use the embedded 256px bitmap, including a switch back
   * to the default: there is no Electron API to restore the packaged icon on a
   * live window/dock. The full-resolution packaged icon (.ico/.icns/.desktop)
   * comes back on the next launch, where startup skips the override for the
   * default logo.
   */
  function applyLogo(logo: LogoId): void {
    tray?.setImage(trayImage(logo));
    if (process.platform === "darwin") {
      // BrowserWindow icons are ignored on macOS; the dock icon is the app icon.
      app.dock?.setIcon(windowImage(logo));
    } else if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setIcon(windowImage(logo));
    }
  }

  /**
   * While auto-check is on, check GitHub for a newer stable release after
   * launch and then periodically (see updateSchedule.ts), and push an event to
   * the renderer for a release not announced yet. Failures are swallowed: it
   * is a best-effort convenience, not a critical path.
   */
  function scheduleBackgroundUpdateChecks(): void {
    updateChecks = scheduleUpdateChecks({
      check: () => checkForUpdates(),
      isEnabled: isAutoCheckEnabled,
      announce: (info) => emit("update:available", info),
      onError: (e) => log.warn("background update check failed", e),
    });
  }

  function createWindow(): void {
    // The window startup makes, not one made after it failed (showWindow()).
    const firstWindow = mainWindow === null && !startupFailed;
    const { logo } = loadConfig();
    rendererReloadTimes = []; // a fresh window gets a fresh crash budget
    mainWindow = new BrowserWindow({
      width: 1280,
      height: 800,
      minWidth: 640,
      minHeight: 480,
      title: options.name,
      // Window/taskbar icon (Linux/Windows; macOS uses the dock icon instead).
      // Only overridden for non-default logos: the packaged multi-size icon
      // (exe-embedded .ico / .desktop entry) stays in charge for the default,
      // and it carries more sizes than the embedded bitmap.
      ...(logo !== DEFAULT_LOGO ? { icon: windowImage(logo) } : {}),
      autoHideMenuBar: true,
      ...titleBarOptions(),
      webPreferences: {
        preload: path.join(__dirname, "../preload/preload.js"),
        // The renderer's text names the app (window.api.appName / appGlyph).
        additionalArguments: [
          `${APP_NAME_ARG}${options.name}`,
          `${APP_GLYPH_ARG}${options.glyph}`,
          // The media server starts before the first window and keeps its port.
          `${MEDIA_ORIGIN_ARG}${mediaOrigin() ?? ""}`,
          // Only the first window's page is part of startup (#558).
          `${STARTUP_ORIGIN_ARG}${firstWindow ? performance.timeOrigin : 0}`,
          ...extraArgs,
        ],
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        devTools: isDevMode(),
      },
    });

    // Window-open / will-navigate are governed globally via app.on("web-contents-created").

    // Closing the window hides it to the tray unless tray support is disabled.
    // A page loaded anew (a reload after a crash, or a new window) shows no
    // update notice, so the next check announces the release again.
    mainWindow.webContents.on("did-finish-load", () => updateChecks?.forget());
    // A page loaded anew has no players yet; it reports once it has mounted.
    // Not did-start-loading: that also fires for a video the page loads.
    mainWindow.webContents.on("did-start-navigation", (e) => {
      if (e.isMainFrame && !e.isSameDocument) remotePlayback.reset();
    });
    // Nor has a crashed one, until it is loaded again.
    mainWindow.webContents.on("render-process-gone", () =>
      remotePlayback.reset(),
    );
    forwardWindowState(mainWindow, emit);
    mainWindow.on("close", (e) => {
      if (isTrayEnabled() && !isQuitting()) {
        e.preventDefault();
        mainWindow?.hide();
      }
    });

    // Windows shutdown / restart / log-off never reaches before-quit; this is
    // the only notice the app gets before the OS kills it.
    mainWindow.on("session-end", () => {
      log.info("session ending; tearing down synchronously");
      teardownSync();
    });

    loadRenderer(mainWindow);
  }

  /** Load the app entry (dev server in development, bundled renderer otherwise). */
  function loadRenderer(win: BrowserWindow): void {
    // Packaged, the env var is not trusted (see setRendererIndex).
    const devUrl = !app.isPackaged && process.env["ELECTRON_RENDERER_URL"];
    if (devUrl) void win.loadURL(devUrl);
    // Not loadFile(): it leaves a "%" in the path unescaped, so the URL would
    // name another file than the one isAppUrl() accepts.
    else void win.loadURL(pathToFileURL(rendererIndex).href);
  }

  /** Show and focus the main window, recreating it if it was destroyed. */
  function showWindow(): void {
    if (isQuitting()) return;
    // Startup has not made the first window yet (a second launch while it
    // waits for the media server): it will, and shows it. One made now would
    // have no media server origin to allow, and a second window would follow.
    // If startup failed instead, a window is still the user's way in.
    if (!mainWindow && !startupFailed) return;
    if (!mainWindow || mainWindow.isDestroyed()) {
      createWindow();
      return;
    }
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  }

  /** Brings the window up for a video a phone asked to play here. Unlike
   *  showWindow() it never makes a window: a new one would not have the
   *  route the command opens. */
  function revealForPlayback(): void {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
  }

  /** The tray menu; while remote access is on, it starts with a line saying so. */
  function trayMenu(): Electron.Menu {
    const remote: Electron.MenuItemConstructorOptions[] = remoteOn
      ? [
          {
            label: "Remote access is on",
            click: () => {
              showWindow();
              emit("settings:open", { tab: "remote" });
            },
          },
          { type: "separator" },
        ]
      : [];
    return Menu.buildFromTemplate([
      ...remote,
      { label: `Show ${options.name}`, click: () => showWindow() },
      {
        label: "Check for Updates…",
        click: () => {
          void checkForUpdates({ force: true })
            .then((info) => {
              if (info?.available) {
                showWindow();
                emit("update:available", info);
              } else if (info) {
                // Reached GitHub and we're current: take the user to the releases
                // page (or the Store product page on Store installs of an
                // app with a Store product ID).
                void shell.openExternal(updateDownloadUrl(null));
              } else {
                // Couldn't reach GitHub (offline / rate-limited): don't silently
                // open a browser; tell the user the check failed.
                void dialog.showMessageBox({
                  type: "warning",
                  title: options.name,
                  message: "Could not check for updates.",
                  detail:
                    "Please check your internet connection and try again.",
                });
              }
            })
            .catch((e) => log.warn("manual update check failed", e));
        },
      },
      { type: "separator" },
      {
        label: "Quit",
        click: () => app.quit(),
      },
    ]);
  }

  /** Redraw the tray for the remote access state: badge, tooltip, menu. */
  function refreshTray(): void {
    if (!tray) return;
    tray.setImage(trayImage(loadConfig().logo));
    tray.setToolTip(
      remoteOn ? `${options.name} — remote access on` : options.name,
    );
    tray.setContextMenu(trayMenu());
  }

  function createTray(): void {
    if (!isTrayEnabled()) return;
    tray = new Tray(trayImage(loadConfig().logo));
    refreshTray();
    // Left-click toggles window visibility (no-op on platforms that don't emit it).
    tray.on("click", () => {
      if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
        mainWindow.hide();
      } else {
        showWindow();
      }
    });
  }

  function installMediaAuthHeader(): void {
    if (!mediaPort) return;
    session.defaultSession.webRequest.onBeforeSendHeaders(
      { urls: [`http://127.0.0.1:${mediaPort}/*`] },
      (details, callback) => {
        callback({
          requestHeaders: {
            ...details.requestHeaders,
            [MEDIA_TOKEN_HEADER]: mediaToken,
          },
        });
      },
    );
  }

  async function installReactDevTools(): Promise<void> {
    if (!isDevMode()) return;
    try {
      const { default: installExtension, REACT_DEVELOPER_TOOLS } =
        await import("electron-devtools-installer");
      const extension = await installExtension(REACT_DEVELOPER_TOOLS, {
        loadExtensionOptions: { allowFileAccess: true },
      });
      log.info(`Added Extension: ${extension.name}`);
    } catch (err) {
      log.warn("React DevTools extension could not be installed", err);
    }
  }

  /**
   * The first launch after the upgrade: merge every workspace's own metadata
   * into the shared library while the window shows how far it has got
   * (library:merge, LibraryMergeModal). Waits for the window to load first, so
   * the progress is on screen before the work starts. Scans start after it.
   */
  async function mergeWorkspacesIntoLibrary(): Promise<void> {
    if (!ws.mergeProgress()) return;
    const contents = mainWindow?.webContents;
    if (contents?.isLoading()) {
      await new Promise<void>((resolve) => {
        contents.once("did-finish-load", () => resolve());
        contents.once("did-fail-load", () => resolve());
      });
    }
    await runLibraryMerge((onProgress) => ws.mergePending(onProgress));
    markStartup("library merge");
  }

  /**
   * The "Try again" of the merge failure notice (library_merge_retry). Each
   * workspace is closed and opened again to merge, so, as for its removal,
   * nothing may be writing into it meanwhile: its scan and passes are stopped
   * and waited for, and the query worker's read-only handle on it is closed.
   * Scanning resumes after.
   */
  async function retryLibraryMerge(): Promise<void> {
    // Pending again from here (Workspaces.beginRetry): the window shows the
    // merge while the scans stop, and nothing else reopens these workspaces.
    const ids = ws.beginRetry();
    if (!ids) return;
    const hold = async ([id, ...rest]: string[]): Promise<void> => {
      if (id === undefined) {
        await runLibraryMerge((onProgress) => ws.retryMerge(onProgress));
        return;
      }
      const scanStopped = scans.abort(id);
      await passes.holding(id, async () => {
        await scanStopped;
        await queryClient.closeWorkspace(id);
        await hold(rest);
      });
    };
    try {
      await hold(ids);
    } catch (e) {
      // The merge did not run, or stopped: the failures stand, and the window
      // is told so rather than left on the modal.
      log.error("could not try the library merge again:", e);
      ws.cancelRetry();
      emit("library:merge", { state: "done", failed: ws.mergeFailures() });
    } finally {
      // At startup nothing has been read before the merge; here the query
      // worker may hold results from before these workspaces merged.
      await queryClient.invalidateCaches();
      // Every scan the hold stopped, in "All" as in a single workspace.
      if (!isQuitting()) scans.start();
    }
  }

  /** Run a merge, telling the window how far it has got and how it ended. */
  async function runLibraryMerge(
    run: (
      onProgress: (progress: LibraryMergeProgress) => void,
    ) => Promise<LibraryMergeFailure[] | null>,
  ): Promise<void> {
    const failed = await run((progress) =>
      emit("library:merge", { state: "running", ...progress }),
    );
    if (failed === null || isQuitting()) return;
    // The workspaces that merged have dropped their own tables: the library is
    // the one copy of their metadata, so it is copied now rather than at the
    // next launch, and only then do their own copies go (not in a session
    // that put the library back from a copy: theirs may hold what it lost).
    // Nothing merged (every one failed, or was on the library already) leaves
    // the library as it was: no copy.
    if (ws.mergedInLastRun() > 0) {
      const copiedAt = backupLibraryNow(libraryDbPath(), libraryBackupDir());
      if (libraryRestoredFrom === null) ws.dropCoveredBackups(copiedAt);
    }
    if (failed.length > 0) {
      log.warn(
        `metadata of ${failed.length} workspace(s) could not be merged: ${failed.map((f) => f.reason).join(", ")}`,
      );
    }
    // The window may have read app_status mid-merge and still be subscribing:
    // app_status reports the outcome too (libraryMergeFailed), so the modal
    // closes even when this event goes unheard.
    emit("library:merge", { state: "done", failed });
  }

  const startup = app.whenReady().then(async () => {
    markStartup("ready");
    // Completely remove the native app menu (File/Edit/View…).
    Menu.setApplicationMenu(null);
    // On Windows and Linux the spell checker downloads Hunspell dictionaries
    // from Google's CDN at startup, breaking the privacy promise in the
    // README. Turning it off is not enough: the download follows the language
    // list, which must be emptied (webPreferences.spellcheck = false and
    // setSpellCheckerEnabled(false) both still download).
    session.defaultSession.setSpellCheckerEnabled(false);
    session.defaultSession.setSpellCheckerLanguages([]);
    restrictPermissions(session.defaultSession);

    ws.bootstrap(resolveCliRoot());
    // Workspaces that merged outside the startup merge (a tag rename reaching
    // every workspace, a removal) kept their own copies until now. Not when the
    // library was just put back from a copy: theirs may hold what it lost.
    if (libraryRestoredFrom === null) {
      ws.dropCoveredBackups(newestBackupTime(libraryBackupDir()));
    }
    markStartup("workspaces");

    // Other PCs. The cipher only after ready: before it, safeStorage may say
    // it cannot encrypt, and a token would be sealed as plain text.
    const tokenCipher = electronTokenCipher(safeStorage);
    const storedPeers = () => loadConfig().peers.items;
    const peersEnabled = () => loadConfig().peers.enabled;
    const clients = peerClients(tokenCipher);
    const monitor = new PeerMonitor({
      peers: storedPeers,
      enabled: peersEnabled,
      clientFor: clients.clientFor,
      patch: patchPeer,
      onChange: () => emit("peers:changed", undefined),
    });
    peerMonitor = monitor;
    // A peer's workspace left active last time, whose peer or workspace is
    // no longer stored, or with the switch off, gives way to a local one.
    const activeRemote = ws.activeRemote();
    if (
      activeRemote &&
      (!peersEnabled() || !sharesWorkspace(storedPeers(), activeRemote))
    ) {
      ws.leaveRemote();
    }
    const peerRouter = createPeerRouter({
      ws,
      monitor,
      peers: storedPeers,
      mediaBase: mediaOrigin,
      isDevMode,
      // Errors are settled by the monitor; nobody awaits this.
      onForeignWorkspace: (peerId) => void monitor.check(peerId),
    });
    installPeerRouter(peerRouter);

    // The media server resolves the DB by workspace ID to serve (independent of the active one).
    ({ port: mediaPort, server: mediaServer } = await startServer(
      (id) => ws.byId(id),
      mediaToken,
      (remoteId, kind, fileId, search, req, res) => {
        const target = parseRemoteWorkspaceId(remoteId);
        // Null for an unknown peer, the switch off, or a token that won't open.
        const client = target && monitor.client(target.peerId);
        if (!target || !client) return false;
        relayPeerMedia(
          client,
          target.hostId,
          kind,
          fileId,
          search,
          req,
          res,
          (f) => monitor.report(target.peerId, f),
        );
        return true;
      },
      (petId) => findPetSheet(petRoots(baseDataDir()), petId),
    ));
    installMediaAuthHeader();
    log.info(`media server on http://127.0.0.1:${mediaPort}`);
    markStartup("media server");

    const pairing = new PairingCodes();
    const peerPairing = new PairingCodes();
    const remoteTheme = createRemoteThemeStore();
    remote = new RemoteServer({
      cert: () => loadOrCreateCert(baseDataDir()),
      config: () => loadConfig().remoteAccess,
      deps: {
        ws,
        queryClient,
        theme: () => remoteTheme.get(),
        css: () =>
          readRemoteCss(baseDataDir(), loadConfig(), remoteTheme.get()),
        logo: () =>
          `data:image/png;base64,${options.logos.app[loadConfig().logo]}`,
        isScanning: (id) => scans.isScanning(id),
        collections: () => ws.collections(),
        peers: {
          // Read on every call: a removed PC, an unshare or the switch turned
          // off shows on the phone's next call.
          shared: () => {
            // One read of the settings for the whole call: this runs for every
            // remote thumbnail.
            const config = loadConfig();
            return sharedPeers(
              config.remoteAccess,
              peerViews(config.peers.items, (id) => monitor.status(id)),
              config.peers.enabled,
            );
          },
          forward: (channel, remoteId, input) =>
            peerRouter.forwardTo(channel, remoteId, input),
        },
        hostName: () => os.hostname(),
        playback: {
          allowed: () => loadConfig().remoteAccess.playbackControl,
          state: (shared) => remotePlayback.state(shared),
          command: (command, device) => remotePlayback.command(command, device),
        },
        edits: {
          setWatchLater: (workspaceId, id, on) => {
            if (on) ws.addToCollection(WATCH_LATER_ID, workspaceId, id);
            else ws.removeFromCollection(WATCH_LATER_ID, workspaceId, id);
            emit("workspace:changed", { activeId: ws.activeId });
          },
          metaChanged: (change) => emit("file:meta-changed", change),
        },
      },
      mediaBase: mediaOrigin,
      mediaToken: () => mediaToken,
      // The phone web app (npm run build:phone), read once on first use. In
      // development `npm run dev` rebuilds it as src/phone changes, so it is
      // read for each request.
      staticFiles: () => loadStaticFiles(path.join(__dirname, "../phone")),
      reloadStaticFiles: !app.isPackaged,
      logoId: () => loadConfig().logo,
      onListeningChange: (on) => {
        remoteOn = on;
        refreshTray();
      },
      pairing,
      peerPairing,
      helloAddresses: () => listeningAddresses({ remote: remote! }),
      addDevice,
      touchDevice,
      tailscaleCert: new TailscaleCert({
        dir: baseDataDir(),
        exec: execTailscale,
        findCli: () =>
          findTailscale({
            platform: process.platform,
            env: process.env,
            exists: (p) =>
              fs.promises.access(p, fs.constants.X_OK).then(
                () => true,
                () => false,
              ),
          }),
      }),
    });
    // A failure must not hold up the window: the feature is off by default
    // and the settings screen shows what went wrong.
    remote.apply().catch((e) => log.warn("remote access failed to start:", e));

    controlServer = await startControlServer();

    // System shutdown / reboot (macOS, Linux): no time for the async gate.
    powerMonitor.on("shutdown", () => {
      log.info("system shutting down; tearing down synchronously");
      teardownSync();
      app.quit();
    });

    const ipcContext: IpcContext = {
      ws,
      queryClient,
      positions,
      mainWindow: () => mainWindow,
      mediaBase: mediaOrigin,
      mediaToken: () => mediaToken,
      remote,
      remoteTheme,
      remotePlayback,
      pairing,
      peerPairing,
      peers: {
        list: storedPeers,
        enabled: peersEnabled,
        monitor,
        cipher: tokenCipher,
        forget: clients.forget,
      },
      isDevMode,
      emit,
      scans,
      applyLogo,
      logos: options.logos,
      deriveAutoTags: autoTagWorker.derive,
      passes,
      commands,
      commandRegistry,
      retryLibraryMerge,
      libraryRestoredFrom: () => libraryRestoredFrom,
      takeOpenedFile: () => {
        const file = openedFile;
        openedFile = null;
        return file;
      },
      crashReports: {
        reportsDir: crash.reportsDir,
        dumpsDir: crash.dumpsDir,
        issueForm: options.crashReportForm
          ? { repo: options.updateRepo, template: options.crashReportForm }
          : null,
        newReportId: crash.newReportId,
      },
    };
    registerIpc(ipcContext);
    markStartup("ipc");
    if (options.setup) {
      await options.setup({
        ...ipcContext,
        handleExtra: handleExtraFor(extraChannels.invoke),
      });
      markStartup("setup");
    }
    // Quit while the app's setup was running: open nothing more.
    if (isQuitting()) return;
    createTray();
    // Dock icon override on macOS (BrowserWindow icons are ignored there).
    // Skipped for the default logo so the packaged .icns keeps its full
    // resolution set.
    if (process.platform === "darwin" && loadConfig().logo !== DEFAULT_LOGO) {
      applyLogo(loadConfig().logo);
    }
    await installReactDevTools();
    createWindow();
    markStartup("window");
    // Does nothing while the switch is off; turning it on starts it.
    monitor.start();
    if (isDevMode()) {
      globalShortcut.register("CommandOrControl+Shift+I", () => {
        mainWindow?.webContents.openDevTools({ mode: "right" });
      });
    }
    app.on("activate", () => showWindow());
    await mergeWorkspacesIntoLibrary();
    // Quit while merging: the teardown has run, so nothing more starts.
    if (isQuitting()) return;
    scans.start();
    scheduleBackgroundUpdateChecks();
  });
  // The startup line is written however startup ends; the renderer writes
  // its own when the first list settles.
  startup.then(
    () => logStartup(isQuitting() ? "quit" : "ok"),
    (e: unknown) => {
      startupFailed = true;
      log.error("startup failed:", e);
      logStartup("failed");
    },
  );

  // Async teardown before quit: leave no live better-sqlite3 handle behind
  // (worker read-only handles, the main-thread fallback, and the per-workspace
  // writers), since unloading the native addon over open connections is a
  // crash risk on exit. Order: abort scans and workspace passes and let them
  // drain (a scan's in-flight ffmpeg runs are killed by the signal, so this is
  // short — and bounded, since a stuck one must not stall quit), then dispose
  // the query worker. The
  // writers are closed by the quit gate's finally below, so that step runs even
  // when the budget cuts this short.
  // Teardown is three steps, in this order, on every quit path:
  //   1. stopIntake()   — sync: hide the window, stop the local servers, abort
  //                       scans. Nothing new gets in after this.
  //   2. drain          — async (shutdown() only): wait, bounded, for scans and
  //                       workspace passes to settle and for the query worker
  //                       to close its handles.
  //   3. finalizeQuit() — sync: close the writers, refuse reopening, remove the
  //                       control file. Always runs, even when 2 was cut short.
  // The async gate (before-quit below) runs 1→2→3; the synchronous paths
  // (teardownSync) run 1→3 with the worker torn down fire-and-forget.
  const SHUTDOWN_DRAIN_WAIT_MS = 1_000;

  function stopIntake(): void {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide();
    mediaServer?.close();
    remote?.stop().catch((e) => log.warn("stopping remote access failed:", e));
    peerMonitor?.stop();
    controlServer?.close();
  }

  async function shutdown(): Promise<void> {
    stopIntake();
    await withTimeout(
      Promise.all([scans.abortAll(), passes.abortAll(), commands.abortAll()]),
      SHUTDOWN_DRAIN_WAIT_MS,
    );
    autoTagWorker.dispose();
    await queryClient.dispose();
  }

  function finalizeQuit(): void {
    quitPhase = "done";
    // Guarded so that a throw here can never leave quitPhase stuck (which
    // would make the app impossible to quit).
    // Positions still held go in before the writers close: quitting mid-video
    // is exactly when the resume point matters.
    try {
      positions.flush();
    } catch (e) {
      log.error("flushing playback positions on quit failed:", e);
    }
    try {
      ws.closeAll();
    } catch (e) {
      log.error("closing workspaces on quit failed:", e);
    }
    try {
      fs.rmSync(controlFilePath(), { force: true });
    } catch {
      /* best-effort cleanup */
    }
  }

  /**
   * Tear down right now, without waiting for anything. Used where the async
   * gate isn't an option: the OS is ending the session, or (macOS) before-quit
   * runs inside applicationShouldTerminate, where cancelling the quit to wait
   * would also cancel a log-out or shutdown in progress. On these paths the
   * worker thread is only *being* terminated at exit (terminateNow), not
   * confirmed closed — the best a synchronous path can do.
   */
  function teardownSync(): void {
    if (quitPhase === "done") return;
    quitPhase = "disposing";
    stopIntake();
    void scans.abortAll();
    void passes.abortAll();
    void commands.abortAll();
    // abortAll stops the program at once, but its cleanup would run after the
    // process is gone.
    commands.discardRunningOutput();
    autoTagWorker.dispose();
    queryClient.terminateNow();
    finalizeQuit();
    // The OS may end the process before will-quit (a Windows log-off never
    // gets there): this run exited as cleanly as it could.
    crashSession.end();
  }

  // Quit gate. Electron does not await async listeners, so the first pass
  // cancels the quit, runs shutdown(), then re-enters app.quit(). A repeated
  // quit request while that is in flight is absorbed rather than started over.
  // The budget here is a backstop over shutdown()'s own bounds (scan drain +
  // worker dispose), derived from them so it always stays above their sum and
  // the normal path completes before it fires.
  const QUIT_BUDGET_MS = SHUTDOWN_DRAIN_WAIT_MS + DISPOSE_TIMEOUT_MS + 2_000;
  app.on("before-quit", (e) => {
    globalShortcut.unregisterAll();
    if (quitPhase === "done") return;
    if (process.platform === "darwin") {
      // See teardownSync(): preventDefault() here would cancel an OS log-out.
      teardownSync();
      return;
    }
    e.preventDefault();
    if (quitPhase === "disposing") return;
    quitPhase = "disposing";
    void withTimeout(shutdown(), QUIT_BUDGET_MS)
      .catch(() => {})
      .finally(() => {
        // Runs on the timeout path too: the writers get closed regardless, and
        // nothing can reopen them afterwards (Workspaces refuses).
        finalizeQuit();
        app.quit();
      });
  });

  // With tray support enabled, closing windows keeps the app resident.
  // Without tray support (e.g. Docker), closing the last window quits.
  app.on("window-all-closed", () => {
    if (!isTrayEnabled()) app.quit();
    /* keep running in tray */
  });
}

/** Mark a main-process startup step (shared/startupTiming.ts). */
function markStartup(step: string): void {
  performance.mark(STARTUP_MARK_PREFIX + step);
}

/** Write main's startup line: the steps it reached, and how it ended. */
function logStartup(outcome: "ok" | "quit" | "failed"): void {
  log.info(
    formatStartupLine(
      "main",
      outcome,
      startupMarks(performance, performance.timeOrigin),
    ),
  );
}

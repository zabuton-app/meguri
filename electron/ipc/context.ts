// What the IPC handler groups need from the main process. app.ts owns the
// live state (window, tray, media server) plus the ScanManager, and hands the
// groups this narrow view of it, so a handler never reaches into app.ts and
// the groups can be registered — and read — one domain at a time. Helpers
// shared by the groups live in helpers.ts.
import type { BrowserWindow } from "electron";
import type { DeriveAutoTags } from "../core/autoTagDeriver.js";
import type { CommandJobs } from "../core/commands/jobs.js";
import type { CommandRegistry } from "../core/commands/registry.js";
import type { PositionWriter } from "../core/positionWriter.js";
import type { QueryWorkerClient } from "../core/queryWorkerClient.js";
import type { WorkspacePasses } from "../core/workspacePasses.js";
import type { Workspaces } from "../core/workspaces.js";
import type { PeerRecord } from "../core/appConfig.js";
import type { PeerMonitor } from "../peers/monitor.js";
import type { TokenCipher } from "../peers/tokenCipher.js";
import type { PairingCodes } from "../remote/pairing.js";
import type { RemoteServer } from "../remote/server.js";
import type { ScanManager } from "../scanManager.js";
import type {
  LogoId,
  PlaybackReport,
  RemoteThemeReport,
} from "../../shared/ipc/schema.js";
import type { LogoImages } from "../app.js";
import type { CrashIssueForm } from "../core/crashReports.js";

export interface IpcContext {
  ws: Workspaces;
  queryClient: QueryWorkerClient;
  /** Coalesces playback-position writes; flushed on quit by app.ts. */
  positions: PositionWriter;
  // Function-typed properties rather than methods: the groups destructure
  // these freely, and none of them relies on `this`.
  /** Live values, read on each call: they change after registration. */
  mainWindow: () => BrowserWindow | null;
  mediaBase: () => string | null;
  /**
   * The media server's X-Api-Token, for main-process code that fetches from
   * mediaBase(). Unlike mediaBase(), it is fixed for the app's lifetime.
   * Never hand it to the renderer: the session injects it there.
   */
  mediaToken: () => string;
  isDevMode: () => boolean;
  /** Send an event to the renderer (no-op when the window is gone). */
  emit: (channel: string, payload: unknown) => void;
  /** Starts and aborts scans; owns the scan state. */
  scans: ScanManager;
  /** Re-apply the logo variant to the live tray and window/dock icons. */
  applyLogo: (logo: LogoId) => void;
  /** The app's logo bitmaps, from startApp()'s options. */
  logos: LogoImages;
  /** Evaluates the auto-tagging engine off the main thread. */
  deriveAutoTags: DeriveAutoTags;
  /**
   * Where passes over every workspace outside a scan run ("Apply to existing
   * files", and any new one of that kind), so that a workspace's removal and
   * quitting can stop them and wait.
   */
  passes: WorkspacePasses;
  /** The remote-access host; apply() after a settings change. */
  remote: RemoteServer;
  /** The theme the renderer last reported, for phones. */
  remoteTheme: { set(t: RemoteThemeReport): void };
  /** The window's "Resume where you left off" preference, for phones. */
  remoteResume: { set(enabled: boolean): void };
  /** What the renderer plays now, for phones (#851). */
  remotePlayback: { report(r: PlaybackReport): void };
  /** The pairing secret, shared with the host that redeems it. */
  pairing: PairingCodes;
  /** The same for the codes another PC redeems. */
  peerPairing: PairingCodes;
  /** The other PCs this one connects to: the stored records and switch (the
   *  one source for every reader), the monitor that checks them, the cipher
   *  their tokens are sealed with, and forget() to drop a removed one's
   *  client. */
  peers: {
    list: () => PeerRecord[];
    enabled: () => boolean;
    monitor: PeerMonitor;
    cipher: TokenCipher;
    forget: (peerId: string) => void;
  };
  /** The queue command runs go through; quitting and removing a workspace
   *  stop its jobs. */
  commands: CommandJobs;
  /** The built-in commands and the user's own from commands.json. */
  commandRegistry: CommandRegistry;
  /** Merge the workspaces the last merge into the library could not, again,
   *  with the progress shown as at startup. */
  retryLibraryMerge: () => Promise<void>;
  /** When the library copy put back at startup was taken (Unix seconds), or
   *  null when the library was sound. */
  libraryRestoredFrom: () => number | null;
  /** Where crash reports and dumps are kept (crashReports.ts), the issue
   *  form they are filed with (null: the app has none), and the report found
   *  at this launch, if any. */
  crashReports: {
    reportsDir: string;
    dumpsDir: string;
    issueForm: CrashIssueForm | null;
    newReportId: string | null;
  };
}

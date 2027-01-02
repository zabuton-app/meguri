// Application-wide settings: the registered workspaces (scan roots) and the
// active one, and the app's own preferences; collections are kept apart, in
// collectionStore.ts. Each root's artifacts are separated into per-root
// directories, so what crosses them is kept here.
// Stored in the shared library (`app_settings`, db.ts), which gives them its
// backups, check and restore (libraryBackup.ts); `config.json`, where they
// used to live, is imported once and then left alone.
import { app } from "electron";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import {
  AutoTagFolderSchema,
  AutoTagKeywordSchema,
  AutoTagRuleSchema,
  LogoIdSchema,
  type LogoId,
  type ConfigProblem,
  HomeModuleSchema,
  type HomeLayout,
  type HomeSettings,
} from "../../shared/ipc/schema.js";
import {
  MAX_AUTO_TAG_KEYWORD_TERMS,
  MAX_AUTO_TAG_KEYWORDS,
  MAX_AUTO_TAG_FOLDER_RULES,
  MAX_AUTO_TAG_RULES,
  MAX_AUTO_TAG_TERMS,
  defaultAutoTagConfig,
  type AutoTagConfig,
} from "../../shared/autoTag.js";
import { MAX_TAG_NAME } from "../../shared/tags.js";
import { isCollectionId } from "../../shared/workspaceIds.js";
import { isNormalizedFolderPath } from "../../shared/folderPath.js";
import {
  emptyScanExclusions,
  MAX_EXCLUDED_FOLDERS,
  MAX_EXCLUSION_PATTERNS,
  PATTERN_KINDS,
  samePattern,
  type ExclusionPattern,
  type PatternKind,
  type ScanExclusions,
} from "../../shared/scanExclusions.js";
import { autoTagSettingsChanged, autoTagSettingsVersion } from "./autoTag.js";
import { isThemeFileName } from "./cssThemes.js";
import type { AutoTagEngine } from "./autoTagDeriver.js";
import { errorCode, openSettingsDb, type DB } from "./db.js";
import log from "./logger.js";
import { libraryDbPath } from "./paths.js";
import { NOTE_MAX_MARKDOWN, normalizeNote } from "../../shared/note.js";

export type HomeConfig = HomeSettings;

export interface AppConfig {
  /** Registered roots (absolute paths, normalized). */
  roots: string[];
  /** Currently active root. null if none is selected. */
  activePath: string | null;
  /** Whether Home is listed, and started on. */
  home: HomeConfig;
  /** Home's modules; null while the default ones are in place. */
  homeLayout: HomeLayout | null;
  /** Optional per-workspace emoji icon, keyed by workspace ID (hash of root path). */
  workspaceEmojis: Record<string, string>;
  /** Update-check preferences (GitHub Releases). */
  update: UpdateConfig;
  /**
   * App logo variant applied to the window and tray icons. Lives here (not in
   * the renderer's localStorage) because the tray and window are created
   * before any renderer exists, so main must be able to read it on its own.
   */
  logo: LogoId;
  /** Auto-tagging rules and dictionary, shared by every workspace (shared/autoTag.ts). */
  autoTag: AutoTagConfig;
  /**
   * User stylesheet (<userData>/custom.css). Lives here rather than in the
   * renderer's localStorage because main owns the file watcher, which runs
   * only while this is on.
   */
  customCss: CustomCssConfig;
  /**
   * File name of the CSS theme picked from <userData>/themes, or null for
   * none. Main reads it to send the theme's contents with the list.
   */
  cssTheme: string | null;
  /** What scans leave out: patterns for every workspace, folders per workspace (#282). */
  scanExclusions: ScanExclusions;
  /** The Markdown a new note starts from, "" for none (#345). */
  noteTemplate: string;
  /** The remote-access host for paired phones (electron/remote/). */
  remoteAccess: RemoteAccessConfig;
  /** The other PCs this one connects to (electron/peers/). */
  peers: PeersConfig;
}

/** A paired phone or PC. Only the SHA-256 of its token is stored. */
export interface RemoteDevice {
  id: string;
  name: string;
  tokenHash: string;
  /** Unix seconds. */
  createdAt: number;
  /** Unix seconds, null until the device is first seen. */
  lastSeenAt: number | null;
  /**
   * The client IP address it last connected from, so the user can notice a
   * device used from somewhere unexpected. Null until it is first seen.
   */
  lastAddress: string | null;
  /**
   * The host the phone paired through: the Tailscale name, or the IP address
   * it connected to. Null for devices paired before it was recorded.
   */
  address: string | null;
  /** Which code paired it. Devices stored before PCs could pair are phones. */
  kind: "phone" | "pc";
}

export interface RemoteAccessConfig {
  /** Off until the user turns it on; nothing listens while it is off. */
  enabled: boolean;
  /** Serve Tailscale's certificate to phones that connect by the ts.net
   *  name. Off until the user opts in: the name goes into public CT logs. */
  tailscaleCert: boolean;
  /** Paired phones may play, pause, seek and turn down this PC's playback
   *  (#851). Off until the user turns it on: it makes sound on this PC. */
  playbackControl: boolean;
  port: number;
  /** Serve every registered workspace, including ones added later. The
   *  checked list below is kept while this is on. */
  shareAll: boolean;
  /** Workspaces the remote API serves while shareAll is off. */
  sharedWorkspaceIds: string[];
  devices: RemoteDevice[];
}

export const DEFAULT_REMOTE_PORT = 47823;

/** A PC this one connects to as a client. */
export interface PeerRecord {
  id: string;
  name: string;
  addresses: string[];
  port: number;
  /** The host's certificate fingerprint, pinned when paired. */
  fingerprint: string;
  lastGoodAddress: string | null;
  /** "safe" is the safeStorage-encrypted buffer as base64; "plain" the token itself. */
  token: { scheme: "safe" | "plain"; value: string };
  /** The host's workspaces; id is the host's own ID. */
  workspaces: { id: string; name: string; emoji?: string }[];
  /** The host's collections; id is the host's own ID. Items are not kept. */
  collections: {
    id: string;
    name: string;
    emoji?: string;
    locked: boolean;
    count: number;
  }[];
  /** Unix seconds. */
  lastConnectedAt: number | null;
  collapsed: boolean;
}

export interface PeersConfig {
  /** Off until the user turns it on. */
  enabled: boolean;
  items: PeerRecord[];
}

export interface CustomCssConfig {
  /** Whether custom.css is applied. Off until the user turns it on. */
  enabled: boolean;
}

const DEFAULT_CUSTOM_CSS_CONFIG: CustomCssConfig = { enabled: false };

export const DEFAULT_LOGO: LogoId = "dark";

function parseLogo(value: unknown): LogoId {
  return LogoIdSchema.catch(DEFAULT_LOGO).parse(value);
}

export interface UpdateConfig {
  /** Whether to check for updates on startup. Defaults to true. */
  autoCheck: boolean;
  /** Version the user chose to skip notifications for (without leading "v"). */
  ignoredVersion: string | null;
  /** Unix ms of the last successful network check; used to throttle. */
  lastCheckAt: number | null;
}

const DEFAULT_UPDATE_CONFIG: UpdateConfig = {
  autoCheck: true,
  ignoredVersion: null,
  lastCheckAt: null,
};

/** Where the settings lived before they moved into the library. */
function configPath(): string {
  return path.join(app.getPath("userData"), "config.json");
}

// Every field of AppConfig, each one row of app_settings (db.ts). A Record so
// a field AppConfig gains has to be named here too.
const FIELD_SET: Record<keyof AppConfig, true> = {
  roots: true,
  activePath: true,
  home: true,
  homeLayout: true,
  workspaceEmojis: true,
  update: true,
  logo: true,
  autoTag: true,
  customCss: true,
  cssTheme: true,
  scanExclusions: true,
  noteTemplate: true,
  remoteAccess: true,
  peers: true,
};
const FIELDS = Object.keys(FIELD_SET) as (keyof AppConfig)[];

/** The row that records config.json as imported (see openStore); never a field. */
export const IMPORTED_KEY = "_config_json_imported_at";

/**
 * The row config.json's collections are imported into, as they were there,
 * for collectionStore.ts to move into its tables: what was there before the
 * collections had tables of their own. Never a field.
 */
export const COLLECTIONS_KEY = "collections";

/**
 * What went wrong reading the settings at startup, for the renderer to tell
 * the user (app_status.configProblem):
 * - "moved-aside": config.json, imported on the first launch after the
 *   settings moved into the library, could not be parsed, so it was renamed to
 *   `config.json.corrupt-<time>` and the app started from defaults.
 * - "unreadable": the library could not be opened, or config.json exists but
 *   could not be read (locked, no permission) or moved aside, so the app runs
 *   on defaults and writes no setting until the next launch.
 */
let configProblem: ConfigProblem | null = null;
// The last settings read or saved successfully, served while a later read
// fails (an update check would otherwise lose its throttle, and so on).
let lastGood: AppConfig | null = null;
// The library the settings were opened in at startup (openStore), and whether
// they could not be read there, in which case nothing is written for the
// session. Opened again when the library's path changes, which only tests do.
let store: { file: string; blocked: boolean } | null = null;

export function configLoadProblem(): ConfigProblem | null {
  ensureStore();
  return configProblem;
}

function defaultConfig(): AppConfig {
  return {
    roots: [],
    activePath: null,
    home: parseHome(undefined),
    homeLayout: null,
    workspaceEmojis: {},
    update: { ...DEFAULT_UPDATE_CONFIG },
    logo: DEFAULT_LOGO,
    autoTag: defaultAutoTagConfig(),
    customCss: { ...DEFAULT_CUSTOM_CSS_CONFIG },
    cssTheme: null,
    scanExclusions: emptyScanExclusions(),
    noteTemplate: "",
    remoteAccess: parseRemoteAccess(undefined),
    peers: parsePeers(undefined),
  };
}

function ensureStore(): { file: string; blocked: boolean } {
  const file = libraryDbPath();
  if (store?.file !== file) {
    configProblem = null;
    lastGood = null;
    store = { file, blocked: !openStore(file) };
  }
  return store;
}

/**
 * Run `fn` on a connection to the settings, opened for it and closed after:
 * nothing holds the library open between reads (Windows could not delete or
 * move it aside, and every close checkpoints the WAL). Settings are read and
 * written rarely enough for the open on each. Null when they are blocked for
 * the session (see openStore); a connection that fails to open throws.
 */
export function withSettings<T>(fn: (db: DB) => T): { value: T } | null {
  const { file, blocked } = ensureStore();
  if (blocked) return null;
  let db: DB;
  try {
    db = openSettingsDb(file);
  } catch (e) {
    // better-sqlite3 throws a plain TypeError, with no SQLite code, when the
    // folder is gone (userData removed or unmounted mid-session).
    throw new SettingsUnavailableError(e);
  }
  try {
    return { value: fn(db) };
  } finally {
    db.close();
  }
}

/**
 * Check the settings in the library at startup, importing config.json the
 * first time. False when they cannot be read, with configProblem set: the app
 * then runs on defaults rather than write them over what it could not read.
 */
function openStore(file: string): boolean {
  let db: DB;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    db = openSettingsDb(file);
  } catch (e) {
    log.error("the settings could not be read from the library", e);
    configProblem = "unreadable";
    return false;
  }
  try {
    const imported =
      db
        .prepare("SELECT 1 FROM app_settings WHERE key = ?")
        .get(IMPORTED_KEY) !== undefined;
    if (!imported && !importConfigJson(db)) return false;
    // Read once now, so a later read that fails serves these (lastGood) and
    // never the defaults, which a whole-field write would save over what is
    // stored (#734). A failure here blocks writes, as any other at startup.
    lastGood = readStored(db);
    return true;
  } catch (e) {
    log.error("the settings could not be imported into the library", e);
    configProblem = "unreadable";
    return false;
  } finally {
    db.close();
  }
}

/**
 * Bring config.json's settings into the library, once: recorded in the same
 * transaction, after which config.json is never read again. The file is left
 * where it is, for an older version of the app to start from. False when it
 * exists but cannot be read now: tried again on the next launch.
 *
 * A library put back from a copy taken before the import has no record of it,
 * and imports config.json again, which has not changed since.
 */
function importConfigJson(db: DB): boolean {
  const read = readConfigJson();
  if (read === null) return false;
  db.transaction(() => {
    writeFields(db, read.config, FIELDS);
    const put = db.prepare(
      "INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
    );
    // Always, as every field is: an import replaces what is stored, and a
    // config.json without collections (or none at all) has none.
    put.run(COLLECTIONS_KEY, JSON.stringify(read.collections ?? []));
    put.run(IMPORTED_KEY, JSON.stringify(Date.now()));
  })();
  if (fs.existsSync(configPath())) {
    log.info("moved the settings from config.json into the library");
  }
  return true;
}

/** config.json's settings, and its collections as they were there. */
interface ImportedConfig {
  config: AppConfig;
  collections?: unknown;
}

/**
 * config.json's settings, defaults when there is none (a first launch) or it
 * could not be parsed and was moved aside, or null when it cannot be read or
 * moved aside (configProblem says which).
 */
function readConfigJson(): ImportedConfig | null {
  const file = configPath();
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return { config: defaultConfig() };
    log.error(
      `config.json could not be read (${code ?? "unknown"}); not importing it`,
    );
    configProblem = "unreadable";
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("not a JSON object");
    }
    const c = parsed as Record<string, unknown>;
    return { config: parseConfig(c), collections: c.collections };
  } catch {
    // Kept for recovery, out of the way. The parse error is not logged: its
    // message quotes the file's text, and that holds folder names.
    const aside = `${file}.corrupt-${fileTimestamp(new Date())}`;
    try {
      fs.renameSync(file, aside);
      log.error(
        `config.json could not be parsed; moved it to ${path.basename(aside)}`,
      );
      configProblem = "moved-aside";
      return { config: defaultConfig() };
    } catch (moveErr) {
      const code = (moveErr as NodeJS.ErrnoException).code;
      log.error(
        `config.json could not be parsed or moved aside (${code ?? "unknown"}); not importing it`,
      );
      configProblem = "unreadable";
      return null;
    }
  }
}

/** The settings as stored: field by field, so one that does not validate
 *  falls back to its default without taking the others with it. */
function parseConfig(c: Record<string, unknown>): AppConfig {
  return {
    roots: Array.isArray(c.roots)
      ? c.roots.filter((x: unknown) => typeof x === "string")
      : [],
    activePath: typeof c.activePath === "string" ? c.activePath : null,
    home: parseHome(c.home),
    homeLayout: parseHomeLayout(c.homeLayout),
    workspaceEmojis: parseEmojiMap(c.workspaceEmojis),
    update: parseUpdateConfig(c.update),
    logo: parseLogo(c.logo),
    autoTag: parseAutoTag(c.autoTag),
    customCss: parseCustomCss(c.customCss),
    cssTheme: parseCssTheme(c.cssTheme),
    scanExclusions: parseScanExclusions(c.scanExclusions),
    noteTemplate: parseNoteTemplate(c.noteTemplate),
    remoteAccess: parseRemoteAccess(c.remoteAccess),
    peers: parsePeers(c.peers),
  };
}

function readStored(db: DB): AppConfig {
  const values: Record<string, unknown> = {};
  const rows = db.prepare("SELECT key, value FROM app_settings").all() as {
    key: string;
    value: string;
  }[];
  for (const { key, value } of rows) {
    try {
      values[key] = JSON.parse(value);
    } catch {
      log.warn(`the setting ${key} could not be parsed; using its default`);
    }
  }
  return parseConfig(values);
}

function writeFields(
  db: DB,
  config: AppConfig,
  keys: readonly (keyof AppConfig)[],
): void {
  const put = db.prepare(
    "INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
  );
  for (const key of keys) put.run(key, JSON.stringify(config[key]));
}

/** The settings could not be opened at all (see withSettings). */
class SettingsUnavailableError extends Error {
  constructor(cause: unknown) {
    super("the settings could not be opened", { cause });
  }
}

/** An error from storage (locked, disk full, gone, …), as opposed to a bug. */
export const isStorageError = (e: unknown) =>
  e instanceof SettingsUnavailableError ||
  errorCode(e)?.startsWith("SQLITE_") === true;

export function loadConfig(): AppConfig {
  try {
    const read = withSettings(readStored);
    if (read === null) return defaultConfig(); // see openStore
    lastGood = structuredClone(read.value);
    return read.value;
  } catch (e) {
    if (!isStorageError(e)) throw e;
    log.warn("the settings could not be read", e);
    return lastGood ? structuredClone(lastGood) : defaultConfig();
  }
}

/** 2026-11-10T12:00:00.000Z → 20261110-120000, safe in a file name. */
function fileTimestamp(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
}

function parseNoteTemplate(value: unknown): string {
  return typeof value === "string" && value.length <= NOTE_MAX_MARKDOWN
    ? value
    : "";
}

function parseRemoteDevice(value: unknown): RemoteDevice | null {
  if (typeof value !== "object" || value === null) return null;
  const d = value as Record<string, unknown>;
  if (
    typeof d.id !== "string" ||
    typeof d.name !== "string" ||
    typeof d.tokenHash !== "string" ||
    typeof d.createdAt !== "number" ||
    !Number.isFinite(d.createdAt)
  ) {
    return null;
  }
  return {
    id: d.id,
    name: d.name,
    tokenHash: d.tokenHash,
    createdAt: d.createdAt,
    lastSeenAt:
      typeof d.lastSeenAt === "number" && Number.isFinite(d.lastSeenAt)
        ? d.lastSeenAt
        : null,
    lastAddress:
      typeof d.lastAddress === "string" && d.lastAddress.length <= 255
        ? d.lastAddress
        : null,
    address:
      typeof d.address === "string" && d.address.length <= 255
        ? d.address
        : null,
    kind: d.kind === "pc" ? "pc" : "phone",
  };
}

function parseHome(value: unknown): HomeConfig {
  const v = (value && typeof value === "object" ? value : {}) as Record<
    string,
    unknown
  >;
  return { show: v.show !== false, startOnHome: v.startOnHome === true };
}

/**
 * Module by module: one that cannot be read (a view from a newer version, say)
 * is dropped and the rest stay. With none left the default is better than an
 * empty Home, which is only for a user who removed them all.
 */
function parseHomeLayout(value: unknown): HomeLayout | null {
  if (!Array.isArray(value)) return null;
  const modules = new Map<string, HomeLayout[number]>();
  for (const entry of value) {
    const { data } = HomeModuleSchema.safeParse(entry);
    if (data && !modules.has(data.id)) modules.set(data.id, data);
  }
  return modules.size > 0 || value.length === 0 ? [...modules.values()] : null;
}

function parseRemoteAccess(value: unknown): RemoteAccessConfig {
  const r =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  return {
    enabled: r.enabled === true,
    tailscaleCert: r.tailscaleCert === true,
    playbackControl: r.playbackControl === true,
    port:
      typeof r.port === "number" &&
      Number.isInteger(r.port) &&
      r.port >= 1024 &&
      r.port <= 65535
        ? r.port
        : DEFAULT_REMOTE_PORT,
    shareAll: r.shareAll === true,
    sharedWorkspaceIds: Array.isArray(r.sharedWorkspaceIds)
      ? r.sharedWorkspaceIds.filter((x: unknown) => typeof x === "string")
      : [],
    devices: Array.isArray(r.devices)
      ? r.devices.flatMap((d: unknown) => parseRemoteDevice(d) ?? [])
      : [],
  };
}

function isStr(v: unknown): v is string {
  return typeof v === "string";
}

// What a host says about itself is checked the same way when it answers
// (peers/pairPeer.ts readHost) and when it is read back from here: a hostile
// or buggy host must not make this PC dial anything it names, nor fill the
// settings with what it likes.
const MAX_PEER_ADDRESSES = 16;
const PEER_WORKSPACE_ID = /^[0-9a-f]{1,32}$/;
const MAX_PEER_WORKSPACE_NAME = 200;
const MAX_PEER_EMOJI = 16;
/** Workspaces, and collections, kept of one host: more than a sidebar can
 *  show, and few enough that the settings stay small. */
export const MAX_PEER_ENTRIES = 256;

/** A port a host listens on (as a PC code allows). */
export function isPeerPort(v: unknown): v is number {
  return (
    typeof v === "number" && Number.isInteger(v) && v >= 1024 && v <= 65535
  );
}

/** The IP addresses among `values`, at most 16. A zone ID names an interface
 *  of the host, which means nothing here. */
export function peerAddresses(values: unknown[]): string[] {
  return values
    .filter(
      (a): a is string => isStr(a) && net.isIP(a) !== 0 && !a.includes("%"),
    )
    .slice(0, MAX_PEER_ADDRESSES);
}

/** A host's workspace as stored, or null for an ID no workspace has. A long
 *  name is cut; an emoji that is no emoji is left out. */
export function peerWorkspace(
  id: unknown,
  name: unknown,
  emoji: unknown,
): PeerRecord["workspaces"][number] | null {
  if (!isStr(id) || !PEER_WORKSPACE_ID.test(id) || !isStr(name)) return null;
  const cut = Array.from(name).slice(0, MAX_PEER_WORKSPACE_NAME).join("");
  return isStr(emoji) && emoji.length > 0 && emoji.length <= MAX_PEER_EMOJI
    ? { id, name: cut, emoji }
    : { id, name: cut };
}

/** A host's collection as stored, or null for an ID no collection has. Name
 *  and emoji are capped like a workspace's. */
export function peerCollection(
  id: unknown,
  name: unknown,
  emoji: unknown,
  locked: unknown,
  count: unknown,
): PeerRecord["collections"][number] | null {
  if (!isStr(id) || !isCollectionId(id) || !isStr(name)) return null;
  const cut = Array.from(name).slice(0, MAX_PEER_WORKSPACE_NAME).join("");
  return {
    id,
    name: cut,
    ...(isStr(emoji) && emoji.length > 0 && emoji.length <= MAX_PEER_EMOJI
      ? { emoji }
      : {}),
    locked: locked === true,
    count:
      typeof count === "number" && Number.isInteger(count) && count >= 0
        ? count
        : 0,
  };
}

/** The first of each ID among a host's workspaces or collections, at most
 *  MAX_PEER_ENTRIES of them. */
export function peerEntries<T extends { id: string }>(entries: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const e of entries) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    out.push(e);
    if (out.length === MAX_PEER_ENTRIES) break;
  }
  return out;
}

function parsePeer(value: unknown): PeerRecord | null {
  if (typeof value !== "object" || value === null) return null;
  const p = value as Record<string, unknown>;
  const t = p.token as Record<string, unknown> | null | undefined;
  if (
    !isStr(p.id) ||
    !isStr(p.name) ||
    !isStr(p.fingerprint) ||
    p.fingerprint.length === 0 ||
    !isPeerPort(p.port) ||
    !t ||
    typeof t !== "object" ||
    (t.scheme !== "safe" && t.scheme !== "plain") ||
    !isStr(t.value) ||
    t.value.length === 0
  ) {
    return null;
  }
  const addresses = Array.isArray(p.addresses)
    ? peerAddresses(p.addresses)
    : [];
  const [lastGood] = peerAddresses([p.lastGoodAddress]);
  return {
    id: p.id,
    name: p.name,
    addresses,
    port: p.port,
    fingerprint: p.fingerprint,
    lastGoodAddress: lastGood ?? null,
    token: { scheme: t.scheme, value: t.value },
    workspaces: Array.isArray(p.workspaces)
      ? peerEntries(
          p.workspaces.flatMap((w: unknown) => {
            const o = w as Record<string, unknown> | null;
            if (!o || typeof o !== "object") return [];
            return peerWorkspace(o.id, o.name, o.emoji) ?? [];
          }),
        )
      : [],
    collections: Array.isArray(p.collections)
      ? peerEntries(
          p.collections.flatMap((c: unknown) => {
            const o = c as Record<string, unknown> | null;
            if (!o || typeof o !== "object") return [];
            return (
              peerCollection(o.id, o.name, o.emoji, o.locked, o.count) ?? []
            );
          }),
        )
      : [],
    lastConnectedAt:
      typeof p.lastConnectedAt === "number" &&
      Number.isFinite(p.lastConnectedAt)
        ? p.lastConnectedAt
        : null,
    collapsed: p.collapsed === true,
  };
}

function parsePeers(value: unknown): PeersConfig {
  const r =
    typeof value === "object" && value !== null
      ? (value as Record<string, unknown>)
      : {};
  return {
    enabled: r.enabled === true,
    items: Array.isArray(r.items)
      ? r.items.flatMap((p: unknown) => parsePeer(p) ?? [])
      : [],
  };
}

function parseCssTheme(value: unknown): string | null {
  return typeof value === "string" && isThemeFileName(value) ? value : null;
}

function parseCustomCss(value: unknown): CustomCssConfig {
  if (!value || typeof value !== "object")
    return { ...DEFAULT_CUSTOM_CSS_CONFIG };
  const c = value as Record<string, unknown>;
  return { enabled: c.enabled === true };
}

/**
 * Entry by entry, like the other fields here: one rule that stopped validating
 * must not take the rest of the configuration with it. A config that has never
 * held the key gets the built-in rules; an emptied list stays empty.
 */
function parseAutoTag(value: unknown): AutoTagConfig {
  if (!value || typeof value !== "object") return defaultAutoTagConfig();
  const c = value as Record<string, unknown>;
  const list = <T>(
    raw: unknown,
    max: number,
    parse: (item: unknown) => T | undefined,
  ): T[] => {
    if (!Array.isArray(raw)) return [];
    const out: T[] = [];
    for (const item of raw.slice(0, max)) {
      const parsed = parse(item);
      if (parsed !== undefined) out.push(parsed);
    }
    return out;
  };
  const term = (item: unknown): string | undefined =>
    typeof item === "string" && item !== "" && item.length <= MAX_TAG_NAME
      ? item
      : undefined;
  return {
    rules: list(
      c.rules,
      MAX_AUTO_TAG_RULES,
      (item) => AutoTagRuleSchema.safeParse(item).data,
    ),
    keywords: list(
      c.keywords,
      MAX_AUTO_TAG_KEYWORDS,
      (item) => AutoTagKeywordSchema.safeParse(keywordFromLegacy(item)).data,
    ),
    // Absent from a configuration written before folder rules existed.
    folders: list(
      c.folders,
      MAX_AUTO_TAG_FOLDER_RULES,
      (item) => AutoTagFolderSchema.safeParse(item).data,
    ),
    // Off only when the user turned it off.
    applyOnScan: c.applyOnScan !== false,
    ignored: list(c.ignored, MAX_AUTO_TAG_TERMS, term),
    // excludedTerms, which an earlier configuration may hold, is no longer
    // read: nothing edited it, and of its defaults STOP_WORDS holds the ones
    // a suggestion could be (公式 never was: suggestions are ASCII words).
  };
}

/**
 * A keyword entry written before an entry had tags of its own, brought to
 * the current shape: its one tag was also the first of its terms, the aliases
 * the rest — one more than the terms may hold, so the last alias goes.
 */
function keywordFromLegacy(item: unknown): unknown {
  if (!item || typeof item !== "object" || "terms" in item) return item;
  const { tag, aliases, ...rest } = item as Record<string, unknown>;
  if (typeof tag !== "string") return item;
  const terms = [
    tag,
    ...(Array.isArray(aliases) ? (aliases as unknown[]) : []),
  ];
  return {
    ...rest,
    terms: terms.slice(0, MAX_AUTO_TAG_KEYWORD_TERMS),
    tags: [tag],
  };
}

function parseUpdateConfig(value: unknown): UpdateConfig {
  if (!value || typeof value !== "object") return { ...DEFAULT_UPDATE_CONFIG };
  const c = value as Record<string, unknown>;
  return {
    autoCheck:
      typeof c.autoCheck === "boolean"
        ? c.autoCheck
        : DEFAULT_UPDATE_CONFIG.autoCheck,
    ignoredVersion:
      typeof c.ignoredVersion === "string" ? c.ignoredVersion : null,
    lastCheckAt: typeof c.lastCheckAt === "number" ? c.lastCheckAt : null,
  };
}

/**
 * Remove any leftover `config.json.<pid>.tmp` files from a run of a version
 * that still wrote config.json and crashed between writeFileSync and
 * renameSync. Safe to call at startup; the single-instance lock means no other
 * process is mid-write.
 */
export function cleanupStaleTemp(): void {
  try {
    const dir = path.dirname(configPath());
    const base = path.basename(configPath());
    for (const name of fs.readdirSync(dir)) {
      if (name.startsWith(`${base}.`) && name.endsWith(".tmp")) {
        fs.rmSync(path.join(dir, name), { force: true });
      }
    }
  } catch {
    // Best-effort cleanup; ignore (e.g. dir doesn't exist yet on first run).
  }
}

/**
 * Replace every setting with `c`. Only for a whole configuration: a change
 * goes through updateConfig, so it cannot revert what another owner wrote.
 */
export function saveConfig(c: AppConfig): void {
  try {
    const saved = withSettings((db) =>
      db.transaction(() => writeFields(db, c, FIELDS))(),
    );
    if (saved !== null) lastGood = structuredClone(c);
  } catch (e) {
    if (!isStorageError(e)) throw e;
    log.error("saveConfig failed", e);
  }
}

/**
 * Read-modify-write of the settings, in one transaction: `mutator` gets the
 * settings as stored, and only the fields it changed are written. A caller
 * that holds a stale snapshot across an `await` (the update checker fetching
 * over the network) cannot revert concurrent changes to unrelated fields
 * (roots, autoTag, …), as long as it changes only its own fields here
 * rather than spreading an old loadConfig() result into saveConfig.
 *
 * A write that fails (a full disk) is logged rather than thrown, so a caller
 * that must know reads the setting back (saveAutoTag).
 */
export function updateConfig(mutator: (c: AppConfig) => AppConfig): void {
  try {
    const saved = withSettings((db) =>
      db
        .transaction(() => {
          const current = readStored(db);
          // Taken before the mutator runs, which may change `current` in place.
          const before = FIELDS.map((k) => JSON.stringify(current[k]));
          const changed = mutator(current);
          writeFields(
            db,
            changed,
            FIELDS.filter((k, i) => JSON.stringify(changed[k]) !== before[i]),
          );
          return changed;
        })
        .immediate(),
    );
    if (saved !== null) lastGood = structuredClone(saved.value);
  } catch (e) {
    if (!isStorageError(e)) throw e;
    log.error("a settings change was not saved", e);
  }
}

/**
 * The auto-tagging settings, and the version they are at: read together, so
 * a pass run with them stops once they change (see applyAutoTags).
 */
export function loadAutoTag(): { config: AutoTagConfig; version: number } {
  return { version: autoTagSettingsVersion(), config: loadConfig().autoTag };
}

/**
 * The one way the auto-tagging settings are saved: a pass under way with the
 * old ones stops — when what the engine runs on changed. Dismissing a
 * suggestion or switching the scan's tagging is no reason to start over.
 * saveConfig logs a failed write instead of throwing, so it is read back, and
 * a full disk is not reported as a successful save.
 */
export function saveAutoTag(config: AutoTagConfig): void {
  const before = engineOf(loadConfig().autoTag);
  updateConfig((c) => ({ ...c, autoTag: config }));
  if (engineOf(config) !== before) autoTagSettingsChanged();
  if (JSON.stringify(loadConfig().autoTag) !== JSON.stringify(config)) {
    throw new Error("auto-tagging settings could not be saved");
  }
}

/**
 * Store the note template (#345), normalized as a note is (only whitespace is
 * none), and return what was stored. Read back for the same reason as
 * saveAutoTag: a write that did not land must not show as saved.
 */
export function saveNoteTemplate(template: string): string {
  const noteTemplate = normalizeNote(template) ?? "";
  updateConfig((c) => ({ ...c, noteTemplate }));
  if (loadConfig().noteTemplate !== noteTemplate) {
    throw new Error("the note template could not be saved");
  }
  return noteTemplate;
}

/** The settings a pass applies, as one comparable value. */
function engineOf({ rules, keywords, folders }: AutoTagConfig): string {
  // Typed as the engine, so a field it gains has to be named here too. Not
  // `whole`: how a caller has it run, not a setting.
  const engine: Required<Omit<AutoTagEngine, "whole">> = {
    rules,
    keywords,
    folders,
  };
  return JSON.stringify(engine);
}

/** Normalize a path (realpath, falling back to resolve on failure). */
export function normalizeDir(p: string): string {
  let normalized: string;
  try {
    normalized = fs.realpathSync(p);
  } catch {
    normalized = path.resolve(p);
  }
  // Windows drive letters are case-insensitive ("c:\x" === "C:\x") but the
  // workspace id is a hash of this string, so a casing difference would split
  // the same folder into two workspaces. Canonicalize to uppercase.
  if (process.platform === "win32") {
    normalized = normalized.replace(/^[a-z]:/, (drive) => drive.toUpperCase());
  }
  return normalized;
}

function parseEmojiMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object") return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === "string" && v) out[k] = v;
  }
  return out;
}

/**
 * Entry by entry. A pattern that no longer compiles is kept: it is what the
 * user wrote, the settings show it with its error, and the scan skips it.
 * A bare string is a regular expression, as patterns were stored before they
 * had a kind (#529).
 */
function parseScanExclusions(value: unknown): ScanExclusions {
  if (!value || typeof value !== "object") return emptyScanExclusions();
  const c = value as Record<string, unknown>;
  const patterns: ExclusionPattern[] = [];
  for (const raw of Array.isArray(c.patterns) ? c.patterns : []) {
    const p = parseExclusionPattern(raw);
    if (p && !patterns.some((q) => samePattern(p, q))) patterns.push(p);
    if (patterns.length >= MAX_EXCLUSION_PATTERNS) break;
  }
  const folders: Record<string, string[]> = {};
  if (c.folders && typeof c.folders === "object") {
    for (const [id, list] of Object.entries(c.folders)) {
      if (!Array.isArray(list)) continue;
      const kept = list.filter(
        (f): f is string =>
          typeof f === "string" && f !== "" && isNormalizedFolderPath(f),
      );
      if (kept.length > 0)
        folders[id] = [...new Set(kept)].slice(0, MAX_EXCLUDED_FOLDERS);
    }
  }
  return { patterns, folders };
}

function parseExclusionPattern(raw: unknown): ExclusionPattern | null {
  if (typeof raw === "string")
    return raw === "" ? null : { kind: "regex", value: raw };
  if (!raw || typeof raw !== "object") return null;
  const { kind, value } = raw as Record<string, unknown>;
  if (
    typeof value !== "string" ||
    value === "" ||
    !PATTERN_KINDS.includes(kind as PatternKind)
  )
    return null;
  return { kind: kind as PatternKind, value };
}

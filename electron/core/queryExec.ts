// Read-only query execution over workspace DBs, shared by the query worker
// thread and the main-thread fallback (used when the worker cannot be
// spawned). Holds its own read-only connection cache keyed by workspace ID —
// WAL mode allows these readers to coexist with the main process's writer.
import * as cw from "./crossWorkspace.js";
import { MANUAL_SORT } from "../../shared/sortDir.js";
import type { DiscoverOrder } from "../../shared/discover.js";
import { openDbReadonly, type DB } from "./db.js";
import { buildGraph } from "./graph/buildGraph.js";
import type { GraphPayload } from "../../shared/ipc/graph.js";
import { buildActivityDays } from "./activityDays.js";
import { buildTimelineCounts } from "./timelineCounts.js";
import type {
  TimelineAxis,
  TimelineCounts,
} from "../../shared/ipc/timeline.js";
import type {
  ActivityDays,
  ActivityMetric,
} from "../../shared/ipc/activity.js";
import type { Core } from "./index.js";
import { resolveOnThisDay } from "./onThisDay.js";
import { countFiles, lastScanAt } from "./queries.js";
import { listTags, type TagAggRow } from "./tagAdmin.js";
import type {
  DuplicatesResult,
  FileRow,
  FolderFilesResult,
  FolderListing,
  HistoryPage,
  HistoryQuery,
  MissingFilesResult,
  SearchQuery,
  SearchResult,
  TagList,
  ExtList,
  WorkspaceStats,
} from "./types.js";

/** One workspace to query: its stable ID plus the on-disk DB file, and the
 *  shared library the handle attaches. */
export interface QueryTarget {
  id: string;
  dbPath: string;
  libraryPath: string;
}

export type QueryRequest =
  | {
      kind: "search";
      targets: QueryTarget[];
      query: SearchQuery;
      refs?: cw.FileRef[];
    }
  | {
      kind: "random";
      targets: QueryTarget[];
      query: SearchQuery;
      refs?: cw.FileRef[];
      /** Files Discovery already dealt this session (made less likely). */
      shown?: cw.FileRef[];
      /** Weighted towards forgotten files (absent) or a plain draw. */
      order?: DiscoverOrder;
    }
  | { kind: "history"; targets: QueryTarget[]; query: HistoryQuery }
  | { kind: "duplicates"; targets: QueryTarget[] }
  | { kind: "missing"; targets: QueryTarget[]; limit: number }
  // prefer: the workspaces in view, whose tags are kept first at the cap.
  | { kind: "tagsList"; targets: QueryTarget[]; prefer?: string[] }
  | { kind: "extensions"; targets: QueryTarget[] }
  | { kind: "stats"; targets: QueryTarget[] }
  // Folder view: one real workspace only (the view is off for All and
  // collections), so these take the first target and ignore the rest.
  | { kind: "folders"; targets: QueryTarget[]; path: string }
  | {
      kind: "graph";
      targets: QueryTarget[];
      query: SearchQuery;
      refs?: cw.FileRef[];
      maxFiles: number;
    }
  | {
      kind: "activity";
      targets: QueryTarget[];
      query: SearchQuery;
      refs?: cw.FileRef[];
      metric: ActivityMetric;
      from: string;
      to: string;
    }
  | {
      kind: "timeline";
      targets: QueryTarget[];
      query: SearchQuery;
      refs?: cw.FileRef[];
      axis: TimelineAxis;
    }
  | {
      kind: "folderFiles";
      targets: QueryTarget[];
      paths: string[];
      /** Rows to return across the whole call (see folderFiles). */
      limit: number;
    }
  // A selection read again by identity: one group per workspace, each matched
  // to its target by id.
  | {
      kind: "filesByIds";
      targets: QueryTarget[];
      groups: { workspaceId: string; fileIds: number[] }[];
    };

export type QueryResponse =
  | SearchResult
  | FileRow[]
  | HistoryPage
  | DuplicatesResult
  | Omit<MissingFilesResult, "scanning">
  | TagList
  | ExtList
  | WorkspaceStats
  | FolderListing
  | FolderFilesResult
  | GraphPayload
  | ActivityDays
  | TimelineCounts;

const DUP_REFS_CACHE_TTL_MS = 5_000;
const DUP_REFS_CACHE_MAX_ENTRIES = 16;

interface DupRefsCacheEntry {
  refs: cw.FileRef[];
  expiresAt: number;
}

/**
 * A value that changes whenever another connection commits to this workspace's
 * database or to the library it attaches. PRAGMA data_version is per
 * connection and only meaningful while that connection stays open.
 */
function dataVersion(db: DB): string {
  const main = db.pragma("data_version", { simple: true }) as number;
  const lib = db.pragma("lib.data_version", { simple: true }) as number;
  return `${main}:${lib}`;
}

/**
 * Whether a query lists a collection in its hand-arranged order. That order is
 * the collection's refs, so it applies only when the refs ARE that order: the
 * duplicates filter also produces refs (duplicate-scan order, and intersected
 * with the collection when both apply), and ordering by those would pass a
 * derived list off as the order the user arranged by hand.
 */
function isStoredOrder(query: SearchQuery, refs?: cw.FileRef[]): boolean {
  return query.sort === MANUAL_SORT && !!refs && !query.duplicates;
}

export class QueryExecutor {
  private dbs = new Map<string, DB>();
  /** Workspaces whose open already failed and was reported (avoids re-warning
   *  on every query; cleared by closeWorkspace/closeAll so a fix is retried). */
  private warned = new Set<string>();
  /**
   * Cache for duplicates-only search refs in the no-collection case.
   * This avoids recomputing duplicate groups on every infinite-scroll page
   * fetch while keeping staleness bounded by a short TTL.
   */
  private dupRefsCache = new Map<string, DupRefsCacheEntry>();
  /**
   * Each workspace's tag counts (listTags) with the dataVersion they were read
   * at. Counting walks every meta_tags row, and the Tags view and the `tag:`
   * suggestions ask again on every open although nothing has changed.
   */
  private tagRowsCache = new Map<
    string,
    { version: string; rows: readonly TagAggRow[] }
  >();

  /** `warn` is injected because this class also runs inside the worker thread,
   *  where the electron-log based logger (which requires the electron module)
   *  is unavailable. */
  constructor(
    private readonly warn: (message: string) => void = () => undefined,
  ) {}

  /** Resolve targets to CoreTargets, opening read-only handles lazily.
   *  Targets whose DB cannot be opened (already removed, permissions,
   *  corruption) are skipped — mirroring Workspaces.allCores(), which skips
   *  failed initializations — but each failure is reported once so missing
   *  results/stats are diagnosable instead of silent. */
  private cores(targets: QueryTarget[]): cw.CoreTarget[] {
    const out: cw.CoreTarget[] = [];
    for (const t of targets) {
      let db = this.dbs.get(t.id);
      if (!db) {
        try {
          db = openDbReadonly(t.dbPath, t.libraryPath);
        } catch (e) {
          if (!this.warned.has(t.id)) {
            this.warned.add(t.id);
            this.warn(
              `failed to open workspace DB ${t.id} read-only; skipping it in query results: ${String(e)}`,
            );
          }
          continue;
        }
        this.warned.delete(t.id);
        this.dbs.set(t.id, db);
      }
      // Only `.db` is touched by the query layer; the rest of Core is
      // main-process state that read-only execution never needs.
      out.push({ id: t.id, core: { db } as Core });
    }
    return out;
  }

  /**
   * Cache key for duplicate refs. Uses query target IDs only because the cache
   * is intentionally limited to the no-collection path (refs undefined).
   */
  private duplicateRefsCacheKey(cores: cw.CoreTarget[]): string {
    return cores.map((c) => c.id).join("\u0001");
  }

  private pruneDupRefsCache(now: number): void {
    for (const [key, entry] of this.dupRefsCache) {
      if (entry.expiresAt <= now) this.dupRefsCache.delete(key);
    }
    while (this.dupRefsCache.size > DUP_REFS_CACHE_MAX_ENTRIES) {
      const oldest = this.dupRefsCache.keys().next().value;
      if (!oldest) break;
      this.dupRefsCache.delete(oldest);
    }
  }

  /**
   * File-ref restriction for search/random requests.
   * The duplicates filter resolves to duplicate refs (intersected with
   * collection refs when both apply) and rides the existing per-workspace
   * fileIds path.
   */
  private resolveRefs(
    cores: cw.CoreTarget[],
    query: SearchQuery,
    refs?: cw.FileRef[],
  ): cw.FileRef[] | undefined {
    if (!query.duplicates) return refs;
    if (refs) return cw.duplicateFileRefs(cores, refs);

    const now = Date.now();
    const key = this.duplicateRefsCacheKey(cores);
    const cached = this.dupRefsCache.get(key);
    if (cached && cached.expiresAt > now) return cached.refs;

    const resolved = cw.duplicateFileRefs(cores);
    this.dupRefsCache.set(key, {
      refs: resolved,
      expiresAt: now + DUP_REFS_CACHE_TTL_MS,
    });
    this.pruneDupRefsCache(now);
    return resolved;
  }

  private tagRows(target: cw.CoreTarget): readonly TagAggRow[] {
    // Read the version before counting: a commit landing in between then
    // leaves newer counts under the older version, which the next call
    // recounts. The other order would keep stale counts under the new one.
    const version = dataVersion(target.core.db);
    const cached = this.tagRowsCache.get(target.id);
    if (cached?.version === version) return cached.rows;
    const rows = listTags(target.core.db);
    this.tagRowsCache.set(target.id, { version, rows });
    return rows;
  }

  run(request: QueryRequest): QueryResponse {
    const cores = this.cores(request.targets);
    // On this day widens for every workspace in view or for none, so its days
    // are settled across them before any one is queried.
    const req =
      "query" in request && request.kind !== "history"
        ? { ...request, query: resolveOnThisDay(cores, request.query) }
        : request;
    switch (req.kind) {
      case "search": {
        const refs = this.resolveRefs(cores, req.query, req.refs);
        // Manual order is the collection's stored order (see isStoredOrder).
        const manual = req.query.sort === MANUAL_SORT;
        const storedOrder = isStoredOrder(req.query, req.refs);
        if (!refs) {
          const query = manual
            ? { ...req.query, sort: undefined, sortDir: undefined }
            : req.query;
          return cw.searchWorkspaces(cores, query);
        }
        return storedOrder
          ? cw.searchCollectionManual(cores, refs, req.query)
          : cw.searchCollection(cores, refs, req.query);
      }
      case "graph": {
        // Same target and order resolution as "search" above.
        const refs = this.resolveRefs(cores, req.query, req.refs);
        return buildGraph(cores, req.query, {
          cap: req.maxFiles,
          refs,
          storedOrder: isStoredOrder(req.query, req.refs),
        });
      }
      case "activity": {
        // Same target resolution as "search" above.
        const refs = this.resolveRefs(cores, req.query, req.refs);
        return buildActivityDays(cores, req.query, {
          metric: req.metric,
          from: req.from,
          to: req.to,
          refs,
        });
      }
      case "timeline": {
        // Same target resolution as "search" above.
        const refs = this.resolveRefs(cores, req.query, req.refs);
        return buildTimelineCounts(cores, req.query, { axis: req.axis, refs });
      }
      case "random": {
        // Random ignores the sort key entirely, manual included.
        const refs = this.resolveRefs(cores, req.query, req.refs);
        return refs
          ? cw.randomCollection(cores, refs, req.query, req.shown, req.order)
          : cw.randomWorkspaces(cores, req.query, req.shown, req.order);
      }
      case "history":
        return cw.listHistoryWorkspaces(cores, req.query);
      case "duplicates":
        return cw.listDuplicatesWorkspaces(cores);
      case "missing":
        return cw.listMissingWorkspaces(cores, req.limit);
      case "extensions":
        return cw.listExtensionsWorkspaces(cores);
      case "tagsList":
        return cw.listTagsWorkspaces(cores, req.prefer, (t) => this.tagRows(t));
      case "stats": {
        let fileCount = 0;
        let scanAt: number | null = null;
        for (const { core } of cores) {
          fileCount += countFiles(core.db);
          const t = lastScanAt(core.db);
          if (t != null && (scanAt == null || t > scanAt)) scanAt = t;
        }
        return { fileCount, lastScanAt: scanAt };
      }
      case "folders": {
        const target = cores[0];
        if (!target) return { path: "", folders: [], fileCount: 0 };
        return cw.listFoldersWorkspace(target, req.path);
      }
      case "folderFiles": {
        const target = cores[0];
        if (!target) {
          return req.paths.map((path) => ({ path, total: 0, rows: [] }));
        }
        return cw.folderFilesWorkspace(target, req.paths, req.limit);
      }
      case "filesByIds":
        return cw.filesByIdsWorkspaces(cores, req.groups);
    }
  }

  invalidateCaches(): void {
    this.dupRefsCache.clear();
  }

  /** Close one workspace's read-only handle (before its data dir is deleted —
   *  Windows cannot remove files that any process still has open). */
  closeWorkspace(id: string): void {
    this.warned.delete(id);
    this.invalidateCaches();
    // A reopened connection counts data_version afresh, so a kept entry could
    // match the new handle's version by accident.
    this.tagRowsCache.delete(id);
    const db = this.dbs.get(id);
    if (!db) return;
    this.dbs.delete(id);
    try {
      db.close();
    } catch {
      /* already closed */
    }
  }

  closeAll(): void {
    this.warned.clear();
    this.invalidateCaches();
    for (const id of [...this.dbs.keys()]) this.closeWorkspace(id);
  }
}

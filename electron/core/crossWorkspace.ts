// Cross-workspace aggregation. Runs the per-DB queries against a set of Cores and
// merges/sorts/paginates in memory so the virtual "All" workspace can list every root.
// A single-element set is the fast path (no merge), so callers use this uniformly.
import { naturalNameKey } from "./nameKey.js";
import { MAX_DUPLICATE_GROUPS } from "../../shared/duplicates.js";
import { MAX_TAG_LIST, qualifiedTagName } from "../../shared/tags.js";
import { resolveSortDir } from "../../shared/sortDir.js";
import type { DiscoverOrder } from "../../shared/discover.js";
import { usesOwnMetadata } from "./db.js";
import type { Core } from "./index.js";
import {
  attachBookmarkSecs,
  attachTags,
  duplicateFileIds,
  duplicateFiles,
  duplicateHashCounts,
  fileIdsByContentHashes,
  filesByContentHashes,
  filesByIds,
  folderFiles,
  listFolders,
  countMissingFiles,
  listMissingFiles,
  listPlayHistory,
  numericCursor,
  randomPicks,
  searchFiles,
  sortValueOf,
  type DuplicateFileRow,
  type HistorySeek,
  type SeekPosition,
} from "./queries.js";
import { listTags, type TagAggRow } from "./tagAdmin.js";
import type {
  DuplicateGroup,
  DuplicatesResult,
  FileRow,
  FolderFilesResult,
  FolderListing,
  HistoryCursor,
  HistoryEntryRow,
  HistoryPage,
  HistoryQuery,
  MissingFileRow,
  MissingFilesResult,
  SearchCursor,
  SearchQuery,
  SearchResult,
  SearchSeekKey,
  TagList,
  ExtList,
  ExtSummary,
  TagSummary,
} from "./types.js";

const DEFAULT_LIMIT = 100;

export interface CoreTarget {
  id: string;
  core: Core;
}

export interface FileRef {
  workspaceId: string;
  fileId: number;
}

/** A collection's file with its place in the collection's own order, which
 *  stays the same as others leave it. */
export interface OrderedRef extends FileRef {
  position: number;
}

/** Stamp each row with its owning workspace ID (file IDs are unique only within a workspace). */
function inject<T extends FileRow>(items: T[], wsId: string): T[] {
  for (const it of items) it.workspaceId = wsId;
  return items;
}

/** Split the incoming cursor into its offset (UI bookkeeping), seek key, and direction. */
function normalizeCursor(cursor: SearchQuery["cursor"]): {
  offset: number;
  key?: SearchSeekKey;
  before: boolean;
} {
  if (cursor != null && typeof cursor === "object") {
    return {
      offset: Math.max(0, cursor.offset),
      key: cursor.key,
      before: Boolean(cursor.before),
    };
  }
  return { offset: numericCursor(cursor), before: false };
}

/** Per-stream seek derived from the global key (see SeekPosition's tie rules). */
function seekFor(
  key: SearchSeekKey,
  wsId: string,
  before = false,
): SeekPosition {
  const tie =
    wsId === key.ws
      ? "after-id"
      : before
        ? wsId < key.ws
          ? "all"
          : "none"
        : wsId > key.ws
          ? "all"
          : "none";
  return { v: key.v, id: key.id, tie, before };
}

/** Seek key of a row (rows carry workspaceId via inject()). */
function keyOf(sort: string | undefined, row: FileRow): SearchSeekKey {
  return { v: sortValueOf(sort, row), ws: row.workspaceId, id: row.id };
}

function nextCursorFrom(
  sort: string | undefined,
  offset: number,
  limit: number,
  items: FileRow[],
  hasMore: boolean,
): SearchCursor | null {
  if (!hasMore || items.length === 0) return null;
  return { offset: offset + limit, key: keyOf(sort, items[items.length - 1]) };
}

function prevCursorFrom(
  sort: string | undefined,
  offset: number,
  limit: number,
  items: FileRow[],
  hasPrev: boolean,
): SearchCursor | null {
  if (!hasPrev || items.length === 0) return null;
  return {
    offset: Math.max(0, offset - limit),
    key: keyOf(sort, items[0]),
    before: true,
  };
}

/** One workspace, no merge needed. Seeks when the cursor carries a key. */
function searchSingle(
  target: CoreTarget,
  query: SearchQuery,
  fileIds?: number[],
): SearchResult {
  const limit = Math.max(1, query.limit ?? DEFAULT_LIMIT);
  const { offset, key, before } = normalizeCursor(query.cursor);
  let items: FileRow[];
  let hasMore: boolean;
  let hasPrev: boolean;
  if (key) {
    const res = searchFiles(
      target.core.db,
      { ...query, cursor: undefined, limit: limit + 1, fileIds },
      seekFor(key, target.id, before),
    );
    const moreInDir = res.items.length > limit;
    const page = res.items.slice(0, limit);
    if (before) page.reverse();
    items = inject(page, target.id);
    hasMore = before ? items.length > 0 : moreInDir;
    hasPrev = before ? moreInDir : offset > 0;
  } else {
    const res = searchFiles(target.core.db, {
      ...query,
      cursor: offset,
      fileIds,
    });
    hasMore = res.nextCursor != null;
    hasPrev = offset > 0;
    items = inject(res.items, target.id);
  }
  return {
    items,
    nextCursor: nextCursorFrom(
      query.sort,
      offset,
      before ? items.length : limit,
      items,
      hasMore,
    ),
    prevCursor: prevCursorFrom(query.sort, offset, limit, items, hasPrev),
  };
}

/** A folder listing of one workspace, its preview rows stamped with it. */
export function listFoldersWorkspace(
  target: CoreTarget,
  path: string,
): FolderListing {
  const listing = listFolders(target.core.db, path);
  for (const folder of listing.folders) inject(folder.previews, target.id);
  return listing;
}

/** Selected folders of one workspace expanded into (stamped) files. */
export function folderFilesWorkspace(
  target: CoreTarget,
  paths: string[],
  limit: number,
): FolderFilesResult {
  const result = folderFiles(target.core.db, paths, { limit });
  for (const entry of result) inject(entry.rows, target.id);
  return result;
}

/**
 * Files read by identity, as (stamped) list rows with their tags.
 *
 * A file that is gone — its row deleted, or dropped from the index — is simply
 * absent from the result: the caller reads a missing row as "no longer there".
 * Which is why a workspace that is not among `cores` (its database could not
 * be opened) fails the call instead: not read is not the same as gone.
 */
export function filesByIdsWorkspaces(
  cores: CoreTarget[],
  groups: { workspaceId: string; fileIds: number[] }[],
): FileRow[] {
  const byId = new Map(cores.map((target) => [target.id, target]));
  const out: FileRow[] = [];
  for (const { workspaceId, fileIds } of groups) {
    const target = byId.get(workspaceId);
    if (!target) throw new Error(`workspace ${workspaceId} is not readable`);
    const rows = filesByIds(target.core.db, [...new Set(fileIds)]);
    // List rows carry their tags.
    attachTags(target.core.db, rows);
    attachBookmarkSecs(target.core.db, rows);
    out.push(...inject(rows, workspaceId));
  }
  return out;
}

export function searchWorkspaces(
  cores: CoreTarget[],
  query: SearchQuery,
): SearchResult {
  if (cores.length === 0) return { items: [], nextCursor: null };
  // Fast path: a single workspace needs no merge/re-sort/re-pagination.
  if (cores.length === 1) return searchSingle(cores[0], query);

  return mergeSearchPages(cores, query);
}

export function searchCollection(
  cores: CoreTarget[],
  refs: FileRef[],
  query: SearchQuery,
): SearchResult {
  if (refs.length === 0) return { items: [], nextCursor: null };
  const idsByWs = new Map<string, number[]>();
  for (const ref of refs) {
    const ids = idsByWs.get(ref.workspaceId) ?? [];
    ids.push(ref.fileId);
    idsByWs.set(ref.workspaceId, ids);
  }
  const targets = cores.filter((target) => idsByWs.has(target.id));
  if (targets.length === 0) return { items: [], nextCursor: null };
  if (targets.length === 1) {
    const target = targets[0];
    return searchSingle(target, query, idsByWs.get(target.id) ?? []);
  }

  return mergeSearchPages(targets, query, idsByWs);
}

/**
 * The collection's own item order ("manual" sort, see shared/sortDir.ts). This
 * order lives in the library (collection_items), not in the workspace databases
 * the query runs on, so it cannot ride orderByFor()/the k-way merge: the refs
 * array *is* the ordering. Paging slices that array and pulls the matching rows
 * by id, then puts them back in refs order.
 */

/** Refs pulled per round trip while filling a page (<= the query layer's MAX_LIMIT). */
const MANUAL_CHUNK = 200;

function refKey(ref: { workspaceId: string; fileId: number }): string {
  return `${ref.workspaceId}:${ref.fileId}`;
}

/**
 * Index in the refs array to resume from. The cursor's `offset` keeps its
 * usual meaning (global row index, which the virtualizer pads with), which a
 * filter that drops entries sets apart from the refs index. The seek key's `v`
 * slot has the place of the first ref not read yet rather than its index:
 * playing a file takes it off Watch Later, and every index after it would then
 * point past files never shown (#1169).
 */
function manualRefIndex(
  refs: OrderedRef[],
  key: SearchSeekKey | undefined,
): number | null {
  if (!key || key.ws !== "" || typeof key.v !== "number") return null;
  const from = key.v;
  const index = refs.findIndex((ref) => ref.position >= from);
  return index === -1 ? refs.length : index;
}

/** Fetch the rows for one slice of refs, keyed for reordering. */
function manualRows(
  cores: CoreTarget[],
  slice: FileRef[],
  query: SearchQuery,
): Map<string, FileRow> {
  const idsByWs = new Map<string, number[]>();
  for (const ref of slice) {
    const ids = idsByWs.get(ref.workspaceId) ?? [];
    ids.push(ref.fileId);
    idsByWs.set(ref.workspaceId, ids);
  }
  const out = new Map<string, FileRow>();
  for (const target of cores) {
    const ids = idsByWs.get(target.id);
    if (!ids?.length) continue;
    // Order is irrelevant here (the refs decide it), so ask for the plain
    // id-ordered page and cap it at exactly the ids we asked about.
    const res = searchFiles(target.core.db, {
      ...query,
      sort: undefined,
      sortDir: undefined,
      cursor: 0,
      limit: ids.length,
      fileIds: ids,
    });
    for (const row of inject(res.items, target.id))
      out.set(refKey({ workspaceId: target.id, fileId: row.id }), row);
  }
  return out;
}

/** Search a collection in its own manual item order, which `refs` are in. */
export function searchCollectionManual(
  cores: CoreTarget[],
  refs: OrderedRef[],
  query: SearchQuery,
): SearchResult {
  const limit = Math.max(1, query.limit ?? DEFAULT_LIMIT);
  const { offset, key, before } = normalizeCursor(query.cursor);

  if (before && key && key.ws === "" && typeof key.v === "number") {
    const endIdx = refs.findIndex((ref) => ref.position >= (key.v as number));
    let pos = endIdx === -1 ? refs.length : endIdx;
    const collected: { row: FileRow; ref: OrderedRef }[] = [];
    while (pos > 0 && collected.length < limit + 1) {
      const start = Math.max(0, pos - MANUAL_CHUNK);
      const slice = refs.slice(start, pos);
      const rows = manualRows(cores, slice, query);
      for (let j = slice.length - 1; j >= 0; j--) {
        if (collected.length >= limit + 1) break;
        const ref = slice[j];
        const row = rows.get(refKey(ref));
        if (row) collected.push({ row, ref });
      }
      pos = start;
    }
    const hasPrev = collected.length > limit;
    const page = collected.slice(0, limit).reverse();
    const items = page.map((p) => p.row);
    const firstRef = page[0]?.ref;
    return {
      items,
      nextCursor:
        items.length > 0
          ? {
              offset: offset + items.length,
              key: { v: key.v, ws: "", id: 0 },
            }
          : null,
      prevCursor:
        hasPrev && firstRef
          ? {
              offset: Math.max(0, offset - limit),
              key: { v: firstRef.position, ws: "", id: 0 },
              before: true,
            }
          : null,
    };
  }

  const resume = manualRefIndex(refs, key);
  const items: FileRow[] = [];
  let firstRef: OrderedRef | undefined;
  let i = resume ?? 0;
  let skip = resume == null ? offset : 0;

  // Keep pulling until the page is full or the refs run out; `i` always lands
  // on the first ref not yet accounted for.
  while ((skip > 0 || items.length < limit) && i < refs.length) {
    const slice = refs.slice(i, i + MANUAL_CHUNK);
    const rows = manualRows(cores, slice, query);
    let consumed = 0;
    for (const ref of slice) {
      if (skip === 0 && items.length >= limit) break;
      consumed++;
      const row = rows.get(refKey(ref));
      if (!row) continue;
      if (skip > 0) {
        skip--;
        continue;
      }
      if (!firstRef) firstRef = ref;
      items.push(row);
    }
    i += consumed;
  }

  const hasMore = i < refs.length;
  return {
    items,
    nextCursor: hasMore
      ? {
          offset: offset + items.length,
          key: { v: refs[i].position, ws: "", id: 0 },
        }
      : null,
    prevCursor:
      offset > 0 && firstRef
        ? {
            offset: Math.max(0, offset - limit),
            key: { v: firstRef.position, ws: "", id: 0 },
            before: true,
          }
        : null,
  };
}

/**
 * k-way merge for the file search. With a keyed cursor every stream seeks
 * straight to its position (no offset re-scan, and no K× deep-OFFSET cost);
 * an offset-only cursor (first page / backward paging / a timeline anchor
 * inside a section) falls back to skipping merged rows. To skip them, each
 * stream reads offset + limit + 1 rows in one query, so memory is
 * O(N × offset) here rather than O(N × batch) as in mergePages: one sort per
 * workspace instead of one per hundred rows skipped (#362). Batches are
 * fetched without tags — the merge discards rows, so tags are attached only
 * to the final page.
 */
function mergeSearchPages(
  targets: CoreTarget[],
  query: SearchQuery,
  idsByWs?: Map<string, number[]>,
): SearchResult {
  const limit = Math.max(1, query.limit ?? DEFAULT_LIMIT);
  const { offset, key, before } = normalizeCursor(query.cursor);
  const batchSize = limit + 1;

  interface SearchStream {
    wsId: string;
    core: Core;
    buffer: FileRow[];
    bufIdx: number;
    exhausted: boolean;
  }

  const fetchInto = (
    stream: SearchStream,
    seek?: SeekPosition,
    size = batchSize,
  ): void => {
    const res = searchFiles(
      stream.core.db,
      {
        ...query,
        cursor: seek ? undefined : 0,
        limit: size,
        fileIds: idsByWs?.get(stream.wsId),
      },
      seek,
      // Only the first fetch goes without a seek, sized by the merge itself.
      { skipTags: true, uncapped: !seek },
    );
    stream.buffer = inject(res.items, stream.wsId);
    stream.bufIdx = 0;
    // Seek fetches return up to batchSize rows (fewer = dry); the initial
    // offset-path fetch signals more via the legacy numeric nextCursor.
    stream.exhausted = seek
      ? res.items.length < batchSize
      : res.nextCursor == null;
  };

  /** Refill from just after the stream's own last row (same-ws continuation). */
  const refill = (stream: SearchStream): void => {
    if (stream.exhausted) {
      stream.buffer = [];
      stream.bufIdx = 0;
      return;
    }
    const last = stream.buffer[stream.buffer.length - 1];
    if (!last) {
      stream.exhausted = true;
      stream.buffer = [];
      stream.bufIdx = 0;
      return;
    }
    fetchInto(stream, {
      v: sortValueOf(query.sort, last),
      id: last.id,
      tie: "after-id",
      before: Boolean(key && before),
    });
  };

  const streams: SearchStream[] = targets.map(({ id, core }) => ({
    wsId: id,
    core,
    buffer: [],
    bufIdx: 0,
    exhausted: false,
  }));
  // No stream can give more than every row before the page plus the page.
  // Fetched a batch at a time, a deep offset cost seconds of sorting (#362).
  for (const stream of streams) {
    if (key) fetchInto(stream, seekFor(key, stream.wsId, before));
    else fetchInto(stream, undefined, offset + batchSize);
  }

  const fwdCmp = comparatorFor(query.sort, query.sortDir);
  const cmp =
    key && before ? (a: FileRow, b: FileRow) => -fwdCmp(a, b) : fwdCmp;
  const heap = new StreamHeap(streams, cmp);
  for (let i = 0; i < streams.length; i++) {
    if (streamHasItem(streams[i])) heap.push(i);
  }

  // With a seek key the streams already start at the page position.
  let toSkip = key ? 0 : offset;
  const collected: FileRow[] = [];
  const want = limit + 1;

  while (!heap.isEmpty() && (toSkip > 0 || collected.length < want)) {
    const si = heap.pop();
    const stream = streams[si];
    const item = stream.buffer[stream.bufIdx];
    stream.bufIdx++;

    if (toSkip > 0) {
      toSkip--;
    } else {
      collected.push(item);
    }

    if (stream.bufIdx >= stream.buffer.length) refill(stream);
    if (streamHasItem(stream)) heap.push(si);
  }

  const items = collected.slice(0, limit);
  if (key && before) items.reverse();
  const byWs = new Map<string, FileRow[]>();
  for (const it of items) {
    const rows = byWs.get(it.workspaceId) ?? [];
    rows.push(it);
    byWs.set(it.workspaceId, rows);
  }
  for (const { id, core } of targets) {
    const rows = byWs.get(id);
    if (rows?.length) {
      attachTags(core.db, rows);
      attachBookmarkSecs(core.db, rows);
    }
  }

  const moreInDir = collected.length > limit;
  const hasMore = key && before ? items.length > 0 : moreInDir;
  const hasPrev = key && before ? moreInDir : offset > 0;

  return {
    items,
    nextCursor: nextCursorFrom(
      query.sort,
      offset,
      key && before ? items.length : limit,
      items,
      hasMore,
    ),
    prevCursor: prevCursorFrom(query.sort, offset, limit, items, hasPrev),
  };
}

/** Minimal buffered-stream shape shared by the search and history merges. */
interface BufferedStream<T> {
  buffer: T[];
  bufIdx: number;
}

function streamHasItem<T>(stream: BufferedStream<T>): boolean {
  return stream.bufIdx < stream.buffer.length;
}

/** Min-heap of stream indices ordered by each stream's current head row. */
class StreamHeap<T> {
  private readonly indices: number[] = [];

  constructor(
    private readonly streams: BufferedStream<T>[],
    private readonly cmp: (a: T, b: T) => number,
  ) {}

  isEmpty(): boolean {
    return this.indices.length === 0;
  }

  push(si: number): void {
    this.indices.push(si);
    this.siftUp(this.indices.length - 1);
  }

  pop(): number {
    const top = this.indices[0];
    const last = this.indices.pop()!;
    if (this.indices.length > 0) {
      this.indices[0] = last;
      this.siftDown(0);
    }
    return top;
  }

  private headAt(heapIdx: number): T {
    const si = this.indices[heapIdx];
    const stream = this.streams[si];
    return stream.buffer[stream.bufIdx];
  }

  private less(a: number, b: number): boolean {
    return this.cmp(this.headAt(a), this.headAt(b)) < 0;
  }

  private siftUp(i: number): void {
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.less(i, parent)) break;
      [this.indices[i], this.indices[parent]] = [
        this.indices[parent],
        this.indices[i],
      ];
      i = parent;
    }
  }

  private siftDown(i: number): void {
    const n = this.indices.length;
    while (true) {
      let smallest = i;
      const left = 2 * i + 1;
      const right = 2 * i + 2;
      if (left < n && this.less(left, smallest)) smallest = left;
      if (right < n && this.less(right, smallest)) smallest = right;
      if (smallest === i) break;
      [this.indices[i], this.indices[smallest]] = [
        this.indices[smallest],
        this.indices[i],
      ];
      i = smallest;
    }
  }
}

/**
 * Cross-workspace play-history timeline. Mirrors history.ts' ORDER BY
 * (played_at DESC, id DESC), then workspaceId. The play history lives in the
 * library every workspace shares, so a play of content two workspaces hold
 * comes back from both under one historyId: the order puts those rows next to
 * each other and the merge keeps the first (the lower workspaceId). A
 * workspace still on its own tables is never deduplicated against. Runs
 * collapsed per workspace are not re-collapsed across workspaces.
 *
 * Every page after the first carries the last row's key: each workspace
 * seeks straight past it, and refills from its own last row, so a deep page
 * reads about as much as the first one.
 */
export function listHistoryWorkspaces(
  cores: CoreTarget[],
  query: HistoryQuery,
): HistoryPage {
  if (cores.length === 0) return { items: [], nextCursor: null };
  const limit = Math.max(1, query.limit ?? DEFAULT_LIMIT);
  const key = typeof query.cursor === "object" ? query.cursor : undefined;
  const offset = Math.max(
    0,
    typeof query.cursor === "number" ? query.cursor : 0,
  );
  const base = { via: query.via };
  const nextCursorOf = (items: HistoryEntryRow[], hasMore: boolean) => {
    const last = items[items.length - 1];
    return hasMore && last
      ? { at: last.playedAt, id: last.historyId, ws: last.workspaceId }
      : null;
  };

  if (cores.length === 1) {
    const { id, core } = cores[0];
    const res = listPlayHistory(
      core.db,
      { ...base, limit, cursor: offset },
      key ? { at: key.at, id: key.id } : undefined,
    );
    const items = inject(res.items, id);
    return { items, nextCursor: nextCursorOf(items, res.nextCursor != null) };
  }

  // A workspace whose merge into the library has not run numbers its own
  // events, so only rows read through the library can be the same event.
  const own = new Set(
    cores.filter(({ core }) => usesOwnMetadata(core.db)).map(({ id }) => id),
  );
  const shared = (ws: string) => !own.has(ws);
  // Rows read through the library sort before the others on a tie, so the
  // copies of one event stay next to each other.
  const cmpWs = (a: string, b: string): number =>
    Number(shared(b)) - Number(shared(a)) || cmpStr(a, b);
  const cmp = (a: HistoryEntryRow, b: HistoryEntryRow): number =>
    b.playedAt - a.playedAt ||
    b.historyId - a.historyId ||
    cmpWs(a.workspaceId, b.workspaceId);
  const same = (a: HistoryEntryRow, b: HistoryEntryRow): boolean =>
    shared(a.workspaceId) &&
    shared(b.workspaceId) &&
    a.historyId === b.historyId &&
    a.playedAt === b.playedAt;

  /** Where a workspace resumes after the key row. Its event at the key's
   *  (at, id) was already listed when it is the key row's copy (both read
   *  through the library) or sorts before the key row. */
  const historySeekFor = (key: HistoryCursor, ws: string): HistorySeek => {
    const listed = (shared(ws) && shared(key.ws)) || cmpWs(ws, key.ws) <= 0;
    // Ids are integers: "after (at, id + 1)" keeps the event (at, id).
    return { at: key.at, id: listed ? key.id : key.id + 1 };
  };

  interface HistoryStream {
    wsId: string;
    core: Core;
    buffer: HistoryEntryRow[];
    bufIdx: number;
    exhausted: boolean;
  }
  const batchSize = limit + 1;
  const fetchInto = (stream: HistoryStream, seek?: HistorySeek): void => {
    const res = listPlayHistory(
      stream.core.db,
      { ...base, limit: batchSize, cursor: 0 },
      seek,
    );
    stream.buffer = inject(res.items, stream.wsId);
    stream.bufIdx = 0;
    stream.exhausted = res.nextCursor == null;
  };

  const streams: HistoryStream[] = cores.map(({ id, core }) => ({
    wsId: id,
    core,
    buffer: [],
    bufIdx: 0,
    exhausted: false,
  }));
  for (const stream of streams) {
    fetchInto(stream, key ? historySeekFor(key, stream.wsId) : undefined);
  }
  const heap = new StreamHeap(streams, cmp);
  for (let i = 0; i < streams.length; i++) {
    if (streamHasItem(streams[i])) heap.push(i);
  }

  let toSkip = offset;
  const collected: HistoryEntryRow[] = [];
  const want = limit + 1;
  let last: HistoryEntryRow | undefined;

  while (!heap.isEmpty() && (toSkip > 0 || collected.length < want)) {
    const si = heap.pop();
    const stream = streams[si];
    const item = stream.buffer[stream.bufIdx];
    stream.bufIdx++;

    const repeat = last !== undefined && same(last, item);
    last = item;
    if (repeat) {
      // Counted neither way: the row it repeats already was. Each copy after
      // the first is dropped, so pages neither repeat nor skip the event.
    } else if (toSkip > 0) {
      toSkip--;
    } else {
      collected.push(item);
    }

    // Refilled only while the page still wants rows: a refill costs a few
    // queries, and one the page ends on would be thrown away.
    const wanting = toSkip > 0 || collected.length < want;
    if (!streamHasItem(stream) && wanting) {
      if (stream.exhausted) {
        stream.buffer = [];
        stream.bufIdx = 0;
      } else {
        const tail = stream.buffer[stream.buffer.length - 1];
        fetchInto(stream, { at: tail.playedAt, id: tail.historyId });
      }
    }
    if (streamHasItem(stream)) heap.push(si);
  }

  const items = collected.slice(0, limit);
  return {
    items,
    nextCursor: nextCursorOf(items, collected.length > limit),
  };
}

/** Bucketing key: hash and size must both match to count as a duplicate. */
function dupKey(hash: string, size: number): string {
  return `${hash}\u0000${size}`;
}

/**
 * The extensions the live files of a set of workspaces have, with how many
 * files have each and which workspaces hold them, most files first, for `ext:`
 * (#731). Files without an extension are left out: `ext:` cannot name them.
 * `ext` has no index, so this reads every live file of each workspace.
 */
export function listExtensionsWorkspaces(cores: CoreTarget[]): ExtList {
  const merged = new Map<string, ExtSummary>();
  for (const { id, core } of cores) {
    const rows = core.db
      .prepare(
        "SELECT ext, COUNT(*) AS n FROM files WHERE deleted_at IS NULL AND ext IS NOT NULL AND ext <> '' GROUP BY ext",
      )
      .all() as { ext: string; n: number }[];
    for (const { ext, n } of rows) {
      const entry = merged.get(ext);
      if (entry) {
        entry.fileCount += n;
        entry.workspaceIds.push(id);
      } else {
        merged.set(ext, { ext, fileCount: n, workspaceIds: [id] });
      }
    }
  }
  const extensions = [...merged.values()].sort(
    (a, b) => b.fileCount - a.fileCount || a.ext.localeCompare(b.ext),
  );
  return { extensions };
}

/**
 * The tag catalog across a set of workspaces, folded by qualified name.
 *
 * Tags live in per-workspace databases with per-database ids, so the union is
 * built on the name — the same identifier the mutation channels use. Counts and
 * per-source breakdowns are summed; a workspace is listed once per tag it holds.
 * Keyed by the exact spelling, not tagIdentityKey: `Trip` in one workspace and
 * `trip` in another are listed apart, as a library holding both lists them —
 * each is a row the screen can rename or merge, which a folded entry is not.
 *
 * Ordering puts user-owned tags first, then namespaces alphabetically, then
 * names case-insensitively. The known auto-meta namespaces get no special
 * treatment here: the set is open, and the renderer applies its own grouping
 * order on top. `prefer`: see capTagList. `rowsOf` lets the query worker
 * serve one workspace's rows from its cache; they are read, never modified.
 */
export function listTagsWorkspaces(
  cores: CoreTarget[],
  prefer?: readonly string[],
  rowsOf: (target: CoreTarget) => readonly TagAggRow[] = (t) =>
    listTags(t.core.db),
): TagList {
  const merged = new Map<string, TagSummary>();
  for (const target of cores) {
    const { id } = target;
    for (const row of rowsOf(target)) {
      const qualified = qualifiedTagName(row.namespace, row.name);
      const entry = merged.get(qualified);
      if (!entry) {
        merged.set(qualified, {
          namespace: row.namespace,
          name: row.name,
          qualified,
          fileCount: row.fileCount,
          bySource: row.bySource.map((s) => ({ ...s })),
          pipelineOwned: row.namespace !== "",
          workspaceIds: [id],
        });
        continue;
      }
      entry.fileCount += row.fileCount;
      entry.workspaceIds.push(id);
      for (const s of row.bySource) {
        const existing = entry.bySource.find((x) => x.source === s.source);
        if (existing) existing.count += s.count;
        else entry.bySource.push({ ...s });
      }
    }
  }

  const tags = [...merged.values()].sort(
    (a, b) =>
      a.namespace.localeCompare(b.namespace) ||
      a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
  );
  for (const tag of tags) {
    tag.bySource.sort((a, b) => a.source.localeCompare(b.source));
  }
  return capTagList(tags, prefer);
}

/**
 * Cut the catalog down to MAX_TAG_LIST.
 *
 * `prefer` names the workspaces being looked at when the catalog spans more
 * than them (the search box completes from every workspace). Their tags are
 * kept first and the others fill what room is left, so a library with more
 * tags than the cap never stops offering the view's own.
 */
function capTagList(
  tags: TagSummary[],
  prefer: readonly string[] | undefined,
): TagList {
  if (tags.length <= MAX_TAG_LIST) return { tags, truncated: false };
  if (!prefer) return { tags: capTags(tags, MAX_TAG_LIST), truncated: true };
  const inView = new Set(prefer);
  const near: TagSummary[] = [];
  const far: TagSummary[] = [];
  for (const tag of tags) {
    (tag.workspaceIds.some((id) => inView.has(id)) ? near : far).push(tag);
  }
  const keptNear = capTags(near, MAX_TAG_LIST);
  const kept = new Set([
    ...keptNear,
    ...capTags(far, MAX_TAG_LIST - keptNear.length),
  ]);
  // Filtering the catalog keeps its order; the split only decides membership.
  return { tags: tags.filter((tag) => kept.has(tag)), truncated: true };
}

/**
 * Cut an over-long catalog down to `limit` without losing a whole class of
 * tags.
 *
 * The ordering puts user-owned tags first, so a plain slice() would drop every
 * generated tag the moment the manual ones alone fill the cap — and with them
 * every `tag:` completion for a resolution or a duration, with nothing but the
 * generic truncation notice to explain it.
 *
 * So each class is guaranteed half the cap, and whatever half a class does not
 * use goes to the other. In the ordinary library that costs the manual list
 * nothing, since a scan produces far fewer than a thousand generated tags; the
 * floor only bites where both classes are over a thousand, and there being cut
 * to half a catalog nobody can read through anyway is the point.
 */
function capTags(tags: TagSummary[], limit: number): TagSummary[] {
  if (tags.length <= limit) return tags;
  const manual = tags.filter((tag) => !tag.pipelineOwned);
  const pipeline = tags.filter((tag) => tag.pipelineOwned);
  const keepPipeline = Math.min(
    pipeline.length,
    Math.max(Math.floor(limit / 2), limit - manual.length),
  );
  // Concatenating in this order preserves the sort: manual tags have an empty
  // namespace, which sorts ahead of every generated one.
  return [
    ...manual.slice(0, limit - keepPipeline),
    ...takeAcrossNamespaces(pipeline, keepPipeline),
  ];
}

/**
 * Take `limit` tags, one namespace at a time, so no namespace can crowd out
 * another.
 *
 * The same failure as the one capTags exists to prevent, a level down: the
 * catalog is sorted by namespace, so slicing the generated tags would empty the
 * ones late in the alphabet first. `codec` is the namespace this actually
 * threatens — its values come from ffprobe and are an open set, unlike the
 * closed vocabularies of `res`, `dur` and `orient`, so it is the only one that
 * can grow far enough to fill the share by itself.
 *
 * `tags` must not repeat an element: membership is tracked by identity, so a
 * duplicate would be kept once and counted once, and the result would run over
 * `limit`. The catalog is folded through a Map before it gets here.
 */
function takeAcrossNamespaces(tags: TagSummary[], limit: number): TagSummary[] {
  if (tags.length <= limit) return tags;
  // Each namespace keeps a cursor rather than being shifted from: shift() is
  // O(n), and one namespace holding most of the catalog would make the round
  // robin quadratic in the size of that namespace.
  const queues = new Map<string, { items: TagSummary[]; at: number }>();
  for (const tag of tags) {
    const queue = queues.get(tag.namespace);
    if (queue) queue.items.push(tag);
    else queues.set(tag.namespace, { items: [tag], at: 0 });
  }
  const kept = new Set<TagSummary>();
  while (kept.size < limit) {
    const before = kept.size;
    for (const queue of queues.values()) {
      if (queue.at === queue.items.length) continue;
      kept.add(queue.items[queue.at++]);
      if (kept.size === limit) break;
    }
    // Unreachable while limit < tags.length, which the early return guarantees —
    // but a loop that only exits on a counter is one edit away from spinning.
    if (kept.size === before) break;
  }
  // Filtering the input rather than concatenating the queues keeps the catalog
  // order; the round robin only decides membership.
  return tags.filter((tag) => kept.has(tag));
}

/**
 * Duplicate groups across a set of workspaces, sorted by reclaimable bytes
 * (size × (copies − 1)) descending. A single workspace resolves with one
 * grouped SQL query; multiple workspaces use a two-pass aggregation so files
 * that are unique within their own DB but duplicated across DBs are found
 * without shipping every row: pass 1 folds each DB's (hash, size, count)
 * tuples into one map, pass 2 fetches full rows only for keys whose combined
 * count exceeds one, and only from the DBs that hold them.
 */
/** Missing files across workspaces, the most recently gone first, at most
 *  `limit` in all. `scanning` is the caller's to set. */
export function listMissingWorkspaces(
  cores: CoreTarget[],
  limit: number,
): Omit<MissingFilesResult, "scanning"> {
  const items: MissingFileRow[] = [];
  let total = 0;
  for (const { id, core } of cores) {
    items.push(...inject(listMissingFiles(core.db, limit), id));
    total += countMissingFiles(core.db);
  }
  items.sort(
    (a, b) =>
      b.deletedAt - a.deletedAt ||
      cmpStr(a.workspaceId, b.workspaceId) ||
      b.id - a.id,
  );
  return { items: items.slice(0, limit), total };
}

export function listDuplicatesWorkspaces(
  cores: CoreTarget[],
): DuplicatesResult {
  const rows =
    cores.length <= 1
      ? cores.length
        ? inject(duplicateFiles(cores[0].core.db), cores[0].id)
        : []
      : collectCrossDuplicateRows(cores);

  const buckets = new Map<string, DuplicateFileRow[]>();
  for (const row of rows) {
    if (row.size == null) continue;
    const key = dupKey(row.contentHash, row.size);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(row);
    else buckets.set(key, [row]);
  }

  const groups: DuplicateGroup[] = [];
  for (const files of buckets.values()) {
    // Same-hash/different-size strays from the hash-only pass-2 lookup land in
    // singleton buckets; drop them here.
    if (files.length < 2) continue;
    files.sort(
      (a, b) =>
        cmpStr(a.workspaceId, b.workspaceId) ||
        cmpStr(a.relPath, b.relPath) ||
        a.id - b.id,
    );
    groups.push({
      contentHash: files[0].contentHash,
      size: files[0].size ?? 0,
      files,
    });
  }
  groups.sort(
    (a, b) =>
      b.size * (b.files.length - 1) - a.size * (a.files.length - 1) ||
      cmpStr(a.contentHash, b.contentHash),
  );

  const truncated = groups.length > MAX_DUPLICATE_GROUPS;
  if (truncated) groups.length = MAX_DUPLICATE_GROUPS;

  // Tags are attached only to surviving rows (the merge above discards strays).
  const byWs = new Map<string, FileRow[]>();
  let fileCount = 0;
  for (const group of groups) {
    fileCount += group.files.length;
    for (const file of group.files) {
      const list = byWs.get(file.workspaceId);
      if (list) list.push(file);
      else byWs.set(file.workspaceId, [file]);
    }
  }
  for (const { id, core } of cores) {
    const list = byWs.get(id);
    if (list?.length) {
      attachTags(core.db, list);
      attachBookmarkSecs(core.db, list);
    }
  }

  return { groups, fileCount, truncated };
}

/** Pass 1 of the cross-workspace aggregation: fold every DB's (hash, size,
 *  count) tuples into the set of duplicated keys, tracking which workspaces
 *  hold each key so pass 2 only queries the DBs that matter. */
function crossDuplicateKeys(cores: CoreTarget[]): {
  keys: Set<string>;
  hashesByWs: Map<string, Set<string>>;
} {
  const counts = new Map<
    string,
    { hash: string; n: number; wsIds: string[] }
  >();
  for (const { id, core } of cores) {
    for (const { hash, size, n } of duplicateHashCounts(core.db)) {
      const key = dupKey(hash, size);
      const entry = counts.get(key);
      if (entry) {
        entry.n += n;
        // Tail-only dedup relies on cores being visited sequentially and
        // duplicateHashCounts emitting each key at most once per DB, so a
        // workspace can only repeat as the immediately preceding entry.
        if (entry.wsIds[entry.wsIds.length - 1] !== id) entry.wsIds.push(id);
      } else {
        counts.set(key, { hash, n, wsIds: [id] });
      }
    }
  }

  const keys = new Set<string>();
  const hashesByWs = new Map<string, Set<string>>();
  for (const [key, entry] of counts) {
    if (entry.n < 2) continue;
    keys.add(key);
    for (const wsId of entry.wsIds) {
      const set = hashesByWs.get(wsId);
      if (set) set.add(entry.hash);
      else hashesByWs.set(wsId, new Set([entry.hash]));
    }
  }
  return { keys, hashesByWs };
}

/** Two-pass cross-workspace duplicate row collection (see listDuplicatesWorkspaces). */
function collectCrossDuplicateRows(cores: CoreTarget[]): DuplicateFileRow[] {
  const { hashesByWs } = crossDuplicateKeys(cores);
  const rows: DuplicateFileRow[] = [];
  for (const { id, core } of cores) {
    const hashes = hashesByWs.get(id);
    if (!hashes?.size) continue;
    rows.push(...inject(filesByContentHashes(core.db, [...hashes]), id));
  }
  return rows;
}

/**
 * Refs of every file that has a duplicate (same rules as
 * listDuplicatesWorkspaces), for use as a search filter via the per-workspace
 * fileIds mechanism. When `refs` is given (a collection is active), the result
 * is the intersection — duplicates that are also collection members.
 */
export function duplicateFileRefs(
  cores: CoreTarget[],
  refs?: FileRef[],
): FileRef[] {
  let dupRefs: FileRef[];
  if (cores.length <= 1) {
    dupRefs = cores.length
      ? duplicateFileIds(cores[0].core.db).map((fileId) => ({
          workspaceId: cores[0].id,
          fileId,
        }))
      : [];
  } else {
    const { keys, hashesByWs } = crossDuplicateKeys(cores);
    dupRefs = [];
    for (const { id, core } of cores) {
      const hashes = hashesByWs.get(id);
      if (!hashes?.size) continue;
      for (const row of fileIdsByContentHashes(core.db, [...hashes])) {
        // Hash-only lookup can return same-hash/different-size strays.
        if (keys.has(dupKey(row.hash, row.size))) {
          dupRefs.push({ workspaceId: id, fileId: row.id });
        }
      }
    }
  }
  if (!refs) return dupRefs;
  const member = new Set(refs.map((r) => `${r.workspaceId}:${r.fileId}`));
  return dupRefs.filter((r) => member.has(`${r.workspaceId}:${r.fileId}`));
}

/** The `lim` strongest picks across workspaces: one weighted sample of the
 *  whole set, since each workspace's keys come from the same A-Res draw. */
function mergePicks(
  picks: { row: FileRow; key: number }[],
  lim: number,
): FileRow[] {
  picks.sort((a, b) => a.key - b.key);
  return picks.slice(0, lim).map((p) => p.row);
}

/** File IDs per workspace, for randomPicks()' `shown`. */
function idsByWorkspace(refs: FileRef[] | undefined): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  for (const ref of refs ?? []) {
    let ids = out.get(ref.workspaceId);
    if (!ids) out.set(ref.workspaceId, (ids = new Set()));
    ids.add(ref.fileId);
  }
  return out;
}

export function randomWorkspaces(
  cores: CoreTarget[],
  query: SearchQuery,
  shown?: FileRef[],
  order?: DiscoverOrder,
): FileRow[] {
  const lim = Math.max(1, query.limit ?? DEFAULT_LIMIT);
  const shownByWs = idsByWorkspace(shown);
  const all: { row: FileRow; key: number }[] = [];
  for (const { id, core } of cores) {
    for (const p of randomPicks(
      core.db,
      { ...query, limit: lim },
      { shown: shownByWs.get(id), order },
    )) {
      p.row.workspaceId = id;
      all.push(p);
    }
  }
  return mergePicks(all, lim);
}

/** Random sampling restricted to a collection's items (per-workspace fileIds). */
export function randomCollection(
  cores: CoreTarget[],
  refs: FileRef[],
  query: SearchQuery,
  shown?: FileRef[],
  order?: DiscoverOrder,
): FileRow[] {
  if (refs.length === 0) return [];
  const lim = Math.max(1, query.limit ?? DEFAULT_LIMIT);
  const idsByWs = new Map<string, number[]>();
  for (const ref of refs) {
    const ids = idsByWs.get(ref.workspaceId) ?? [];
    ids.push(ref.fileId);
    idsByWs.set(ref.workspaceId, ids);
  }
  const shownByWs = idsByWorkspace(shown);
  const all: { row: FileRow; key: number }[] = [];
  for (const { id, core } of cores) {
    const fileIds = idsByWs.get(id);
    if (!fileIds?.length) continue;
    for (const p of randomPicks(
      core.db,
      { ...query, fileIds, limit: lim },
      { shown: shownByWs.get(id), order },
    )) {
      p.row.workspaceId = id;
      all.push(p);
    }
  }
  return mergePicks(all, lim);
}

/**
 * Mirror queries.ts' ORDER BY, with workspaceId (then id) as the stable
 * cross-workspace tiebreak. The id term follows each sort's SQL tiebreak:
 * fixed ASC for most sorts, but direction-following for name (see below).
 * Kept in lockstep with orderByFor() in queries/files.ts — the k-way merge
 * assumes each per-DB stream arrives in exactly this order, so any change to
 * one side must be applied to both.
 */
export function comparatorFor(
  sort?: string,
  dir?: string,
): (a: FileRow, b: FileRow) => number {
  const direction = resolveSortDir(sort, dir);
  switch (sort) {
    case "rating":
      return (a, b) => cmpNum(a.rating, b.rating, direction) || tiebreak(a, b);
    case "captured":
      return (a, b) =>
        cmpNullableNum(a.capturedAt, b.capturedAt, direction) || tiebreak(a, b);
    case "btime":
      return (a, b) =>
        cmpNullableNum(a.btime, b.btime, direction) || tiebreak(a, b);
    case "addedAt":
      // Never NULL (see sortSpecFor).
      return (a, b) =>
        cmpNullableNum(a.addedAt, b.addedAt, direction) || tiebreak(a, b);
    case "name": {
      // orderByFor()'s name sort tiebreaks on id following the sort direction
      // (so the index can serve the DESC scan); mirror that here. Keys are
      // computed once per path: the graph sorts tens of thousands of rows.
      const keys = new Map<string, string>();
      const keyOf = (relPath: string) => {
        let key = keys.get(relPath);
        if (key === undefined) {
          key = naturalNameKey(relPath);
          keys.set(relPath, key);
        }
        return key;
      };
      return (a, b) =>
        cmpStr(keyOf(a.relPath), keyOf(b.relPath), direction) ||
        cmpStr(a.workspaceId, b.workspaceId) ||
        cmpNum(a.id, b.id, direction);
    }
    case "accessed":
      return (a, b) =>
        cmpNullableNum(a.lastAccessedAt, b.lastAccessedAt, direction) ||
        tiebreak(a, b);
    case "hash":
      return (a, b) =>
        cmpNullableStr(
          a.contentHash ?? null,
          b.contentHash ?? null,
          direction,
        ) || tiebreak(a, b);
    default:
      return (a, b) =>
        cmpStr(a.workspaceId, b.workspaceId) || cmpNum(a.id, b.id, direction);
  }
}

function tiebreak(a: FileRow, b: FileRow): number {
  return cmpStr(a.workspaceId, b.workspaceId) || a.id - b.id;
}

function cmpNum(a: number, b: number, dir: "asc" | "desc"): number {
  return dir === "asc" ? a - b : b - a;
}

function cmpStr(a: string, b: string, dir: "asc" | "desc" = "asc"): number {
  const result = cmpCodePoints(a, b);
  return dir === "asc" ? result : -result;
}

/**
 * Strings in SQLite's BINARY order (UTF-8 bytes), which is code point order.
 * A plain `<` compares UTF-16 code units, which puts a surrogate pair (an
 * emoji) before U+E000–U+FFFF (full-width `（`), where each database puts it
 * after — and the merge must agree with the order its streams arrive in (#485).
 */
function cmpCodePoints(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a.charCodeAt(i);
    const y = b.charCodeAt(i);
    if (x !== y) return codePointRank(x) - codePointRank(y);
  }
  return a.length - b.length;
}

/**
 * At the first differing code unit, move the surrogates (0xD800–0xDFFF) above
 * U+E000–U+FFFF. Everything else is already in code point order, and two
 * surrogate pairs that differ compare correctly on their first differing unit.
 */
function codePointRank(unit: number): number {
  if (unit >= 0xe000) return unit - 0x800;
  if (unit >= 0xd800) return unit + 0x2000;
  return unit;
}

/** Sort NULLs last in both directions, matching the SQL ORDER BY expressions. */
function cmpNullableStr(
  a: string | null,
  b: string | null,
  dir: "asc" | "desc",
): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return cmpStr(a, b, dir);
}

/** Sort NULLs last in both directions, matching the SQL ORDER BY expressions. */
function cmpNullableNum(
  a: number | null,
  b: number | null,
  dir: "asc" | "desc",
): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return cmpNum(a, b, dir);
}

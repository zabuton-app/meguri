import fsp from "node:fs/promises";
import path from "node:path";
import { pool } from "../core/concurrency.js";
import { readDownloadOrigin } from "../core/downloadOrigin.js";
import { photoDetailsOf } from "../core/photoDetails.js";
import { absPathOf } from "../core/tags.js";
import { handle } from "../core/ipcHandler.js";
import { isRemuxedVideo } from "../../shared/playbackTracks.js";
import { realPathInsideRoot } from "../core/paths.js";
import { probePlaybackMetadata } from "../core/playbackMetadata.js";
import * as q from "../core/queries.js";
import type {
  DuplicatesResult,
  FileRow,
  HistoryPage,
  MissingFilesResult,
  SearchResult,
  SimilarImagesResult,
} from "../core/types.js";
import { MAX_BULK_FILES } from "../../shared/tags.js";
import type { IpcContext } from "./context.js";
import {
  bulkTargetCores,
  coreById,
  queryTargets,
  scopedCores,
} from "./helpers.js";
import { subtitleCues } from "./subtitles.js";

export function registerFileHandlers(ctx: IpcContext): void {
  const { ws, queryClient, positions, emit, scans } = ctx;

  // List queries can be invalidated by the renderer just as the active workspace
  // disappears (e.g. removing the last workspace). Return empty instead of throwing
  // so a brief race during workspace:changed doesn't surface as an error toast.
  handle("files_search", ({ query }) => {
    const collection = ws.activeCollection();
    return collection
      ? queryClient.run<SearchResult>({
          kind: "search",
          targets: queryTargets(ws.allCores()),
          // Folders belong to one workspace; a collection spans several and
          // has no folder view, so a folder scope has nothing to mean here.
          query: { ...query, folder: undefined },
          refs: collection.items,
        })
      : queryClient.run<SearchResult>({
          kind: "search",
          targets: queryTargets(ws.queryCores()),
          query,
        });
  });
  handle("files_random", ({ query, shown, order }) => {
    const collection = ws.activeCollection();
    return collection
      ? queryClient.run<FileRow[]>({
          kind: "random",
          targets: queryTargets(ws.allCores()),
          query: query ?? {},
          refs: collection.items,
          shown,
          order,
        })
      : queryClient.run<FileRow[]>({
          kind: "random",
          targets: queryTargets(ws.queryCores()),
          query: query ?? {},
          shown,
          order,
        });
  });
  handle("file_get", async ({ id, workspaceId }) => {
    const { db, root } = coreById(ws, workspaceId);
    q.recordAccess(db, id);
    const file = q.fileDetail(db, id);
    if (
      file?.kind === "video" &&
      file.meta == null &&
      isRemuxedVideo(file.codec, file.ext)
    ) {
      // The checked canonical path is the one ffprobe reads, as the media
      // server does, so both share one probe.
      const real = await realPathInsideRoot(file.absPath, root);
      if (!real) return file;
      // Before the scan stores metadata, opening details waits for the shared
      // playback probe: a free slot, then up to five seconds of ffprobe.
      const meta = await probePlaybackMetadata(real).catch(() => null);
      return { ...file, meta };
    }
    return file;
  });
  handle("file_download_origin", ({ id, workspaceId }) => {
    if (process.platform !== "darwin") return [];
    const core = ws.byId(workspaceId);
    const abs = core && absPathOf(core.db, id);
    return core && abs ? readDownloadOrigin(abs, core.root) : [];
  });
  // What the detail view lists about a photo (#725), read when it opens.
  handle("file_photo_details", ({ id, workspaceId }) =>
    photoDetailsOf(coreById(ws, workspaceId), id),
  );
  handle("file_subtitles", ({ id, workspaceId, track, windowStart }) =>
    subtitleCues(coreById(ws, workspaceId), id, track, windowStart),
  );
  handle("file_set_rating", ({ id, workspaceId, rating }) =>
    q.setRating(coreById(ws, workspaceId).db, id, rating),
  );
  handle("file_set_favorite", ({ id, workspaceId, favorite }) =>
    q.setFavorite(coreById(ws, workspaceId).db, id, favorite),
  );
  handle("file_set_note", ({ id, workspaceId, note }) =>
    q.setNote(coreById(ws, workspaceId).db, id, note),
  );
  // Favorite / rating over a whole selection. One transaction per database; the
  // Cores are resolved before the first write, so an unknown workspace id fails
  // the call rather than leaving the earlier workspaces already changed.
  handle("files_bulk_meta", ({ targets, favorite, rating }) => {
    const groups = bulkTargetCores(ws, targets);
    const total = { files: 0, skipped: 0 };
    for (const { core, fileIds } of groups) {
      const r = q.bulkSetMeta(core.db, fileIds, { favorite, rating });
      total.files += r.files;
      total.skipped += r.skipped;
    }
    return total;
  });
  // The rows a bulk edit was sent for, as they now stand: what the selection
  // reads again afterwards, since a selected row need not be in any list.
  handle("files_by_ids", ({ targets }) => {
    const groups = bulkTargetCores(ws, targets);
    return queryClient.run<FileRow[]>({
      kind: "filesByIds",
      targets: queryTargets(
        groups.map(({ workspaceId, core }) => ({ id: workspaceId, core })),
      ),
      groups: groups.map(({ workspaceId, fileIds }) => ({
        workspaceId,
        fileIds,
      })),
    });
  });
  handle("file_delete_from_index", async ({ id, workspaceId }) => {
    const deleted = q.deleteFromIndex(coreById(ws, workspaceId).db, id);
    // Await so the renderer's refetch after this resolves can't race a stale
    // duplicate-refs cache (the scan path awaits for the same reason).
    await queryClient.invalidateCaches();
    // Drop any collection refs to the now-removed file so item counts stay accurate.
    // Only broadcast when a collection actually changed; otherwise the renderer's
    // own cache invalidation after delete already covers it.
    if (ws.removeFileFromAllCollections(workspaceId, id)) {
      emit("workspace:changed", { activeId: ws.activeId });
    }
    return deleted;
  });
  handle("file_record_play", ({ id, workspaceId, via, position }) => {
    q.recordPlay(coreById(ws, workspaceId).db, id, via, position ?? null);
    // Played means no longer "to watch later" (see Workspaces.removeFromWatchLater).
    ws.removeFromWatchLater(workspaceId, id);
  });
  // Where playback stands. Resolved at write time, not now: a held write can
  // outlive the workspace, and coreById then throws into the writer's log.
  handle(
    "file_save_position",
    ({ id, workspaceId, position, duration, ended, urgent }) => {
      positions.queue(
        `${workspaceId}:${id}`,
        () =>
          void q.savePlayPosition(coreById(ws, workspaceId).db, id, {
            position,
            duration,
            ended,
          }),
        urgent,
      );
    },
  );
  // History and duplicates follow the catalog scope rule (see scopedCores):
  // a collection is a file set, not a scope, so the timeline stays meaningful
  // while one is active.
  handle("history_list", ({ query }) =>
    queryClient.run<HistoryPage>({
      kind: "history",
      targets: queryTargets(scopedCores(ws)),
      query: query ?? {},
    }),
  );
  handle("duplicates_list", () =>
    queryClient.run<DuplicatesResult>({
      kind: "duplicates",
      targets: queryTargets(scopedCores(ws)),
    }),
  );
  handle("similar_images_list", () =>
    queryClient.run<SimilarImagesResult>({
      kind: "similarImages",
      targets: queryTargets(scopedCores(ws)),
    }),
  );
  // Missing files follow the catalog scope rule too (#277). A workspace being
  // scanned is left out of both: until its scan is through, the files it has
  // not reached yet read as missing (every one of them during a rebuild), and
  // removing one would drop a file the scan is about to find again.
  handle("missing_files_list", async () => {
    const cores = scopedCores(ws);
    const idle = cores.filter(({ id }) => !scans.isScanning(id));
    const result = await queryClient.run<Omit<MissingFilesResult, "scanning">>({
      kind: "missing",
      targets: queryTargets(idle),
      limit: MAX_BULK_FILES,
    });
    return { ...result, scanning: idle.length < cores.length };
  });
  handle("missing_files_purge", async ({ targets }) => {
    let removed = 0;
    let collectionsChanged = false;
    const thumbs: string[] = [];
    try {
      // Every row and collection entry goes before the first await: a removed
      // id can be handed to a new file (rowids are reused from the top), so
      // nothing may point at it by then (#262), and a workspace removed
      // meanwhile cannot leave the rest half done.
      for (const { workspaceId, core, fileIds } of bulkTargetCores(
        ws,
        targets,
      )) {
        if (scans.isScanning(workspaceId)) continue;
        const gone = q.purgeMissingFiles(core.db, fileIds);
        removed += gone.length;
        if (ws.removeFilesFromAllCollections(workspaceId, gone)) {
          collectionsChanged = true;
        }
        const dir = core.thumbsDir();
        for (const id of gone) thumbs.push(path.join(dir, `${id}.webp`));
      }
    } finally {
      // Also when a later workspace failed: the earlier ones are done.
      if (collectionsChanged) {
        emit("workspace:changed", { activeId: ws.activeId });
      }
      if (removed > 0) await queryClient.invalidateCaches();
    }
    await pool(thumbs, 8, (file) =>
      fsp.rm(file, { force: true }).catch(() => {
        // Best-effort: a leftover is overwritten if the id is used again.
      }),
    );
    return { removed };
  });
  // Clears every workspace's history, whichever view asked: the play history
  // lives in the library they all share.
  handle("history_clear", () => {
    // Positions still held would otherwise land after the clear and bring
    // back the resume points it is meant to remove.
    positions.flush();
    for (const { core } of ws.metadataCores()) {
      q.clearPlayHistory(core.db);
    }
  });
}

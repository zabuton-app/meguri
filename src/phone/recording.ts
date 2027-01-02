// Tells the host what is opened and played here, so that it counts as if it had
// been on the PC (#1156): the history, Watch Later and where to carry on.
//
// Apart from the desktop's usePlaybackPosition, which reads the lists again
// while a file is open. Here the next swipe goes by the list under the file, so
// the lists wait until it closes (refreshAfterRecords).
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api, type Bridge } from "@/ipc/client";
import {
  createPositionReporter,
  endedSample,
  type PositionReport,
  type PositionSample,
} from "@/lib/positionReporter";
import {
  dropFromWatchLaterCache,
  invalidateCollectionSearches,
  invalidateInProgressSearches,
  invalidatePlayedSearches,
  patchFileDetailInCache,
  patchFileRowInCaches,
} from "@/lib/queryCache";
import { isRemoteId } from "@/lib/remote";
import { resumePointOf, resumeProgressOf } from "@shared/resume";
import type { OpenFile } from "./ResultList";

const pending = new Set<Promise<unknown>>();
// A file left Watch Later since the lists were last read again.
let leftWatchLater = false;
// A file is open: the next swipe goes by the list under it.
let held = false;

/** Holds the lists still while a file is open. */
export function holdLists(on: boolean): void {
  held = on;
}

/** Sends a record. One that fails is lost: the next one carries on from there. */
function send(call: Promise<unknown>): Promise<boolean> {
  const done = call.then(
    () => true,
    () => false,
  );
  pending.add(done);
  void done.then(() => pending.delete(done));
  return done;
}

/** Resolves once the host has answered every record sent so far. */
export async function recordsSettled(): Promise<void> {
  await Promise.all(pending);
}

/** Reads again the lists that records can change, once the host has them. Not
 *  while a file is open, which then resolves false: its close does it. */
export async function refreshAfterRecords(qc: QueryClient): Promise<boolean> {
  await recordsSettled();
  if (held) return false;
  invalidatePlayedSearches(qc);
  invalidateInProgressSearches(qc);
  if (leftWatchLater) invalidateCollectionSearches(qc);
  leftWatchLater = false;
  return true;
}

async function recordPlay(qc: QueryClient, file: OpenFile): Promise<boolean> {
  const ok = await send(
    api.fileRecordPlay(file.id, file.workspaceId, "browser").then(() => {
      const before = qc.getQueryData(["workspaces_list"]);
      dropFromWatchLaterCache(qc, file.workspaceId, file.id);
      if (qc.getQueryData(["workspaces_list"]) !== before)
        leftWatchLater = true;
    }),
  );
  // Audio can start and stop with its file closed.
  if (ok && !held) void refreshAfterRecords(qc);
  return ok;
}

/** Records the file on screen as opened, once it has loaded. An image has no
 *  player, so seeing it is its play, as on the desktop. */
export function useRecordView(
  file: (OpenFile & { kind: string }) | null | undefined,
): void {
  const qc = useQueryClient();
  const { workspaceId, id, kind } = file ?? {};
  useEffect(() => {
    // Another PC's files are read-only.
    if (!workspaceId || id === undefined || isRemoteId(workspaceId)) return;
    if (kind === "image") void recordPlay(qc, { workspaceId, id });
    else
      void send(
        // The host's own channel, not the desktop's IPC.
        (window as unknown as { api: Bridge }).api.invoke("file_record_open", {
          id,
          workspaceId,
        }),
      );
  }, [workspaceId, id, kind, qc]);
}

/** What a player tells about its file, as it happens. */
export interface PlayReport {
  onPlaying(): void;
  onTime(sample: PositionSample): void;
  onPause(sample: PositionSample): void;
  onEnded(sample: PositionSample): void;
}

/** Records the plays of `file` and where each one got to. */
export function usePlayRecording(
  file: OpenFile | null | undefined,
): PlayReport {
  const qc = useQueryClient();
  const target = file && !isRemoteId(file.workspaceId) ? file : null;
  const workspaceId = target?.workspaceId;
  const id = target?.id;

  // One per file, so that nothing of the next is booked on the last.
  const visit = useMemo(() => {
    if (!workspaceId || id === undefined) return null;
    const report = ({ urgent, ...sample }: PositionReport) => {
      const sent = send(
        api.fileSavePosition(id, workspaceId, { ...sample, urgent }),
      );
      // The progress bars need not creep along while it plays.
      if (!urgent) return;
      const { position, duration, ended } = sample;
      const resumePosition = resumePointOf(position, duration, ended);
      const patch = {
        resumePosition,
        progress: resumeProgressOf(resumePosition, duration),
      };
      patchFileRowInCaches(qc, workspaceId, id, patch);
      patchFileDetailInCache(qc, workspaceId, id, patch);
      if (!held) void sent.then(() => refreshAfterRecords(qc));
    };
    return {
      file: { workspaceId, id },
      // Nothing is reported before it has played: opening a file must not
      // overwrite where it was left.
      played: false,
      recorded: false,
      reporter: createPositionReporter(report),
    };
  }, [workspaceId, id, qc]);

  const visitRef = useRef(visit);
  // Layout effects: no media event can come between the switch to another file
  // and these.
  useLayoutEffect(() => {
    visitRef.current = visit;
    if (!visit) return;
    const leave = () => {
      if (visit.played) visit.reporter.flush();
    };
    // A phone may never run the page again once it is hidden.
    const onVisibility = () => {
      if (document.visibilityState === "hidden") leave();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      leave();
    };
  }, [visit]);

  return useMemo<PlayReport>(
    () => ({
      onPlaying: () => {
        const v = visitRef.current;
        if (!v) return;
        v.played = true;
        if (v.recorded) return;
        v.recorded = true;
        void recordPlay(qc, v.file).then((ok) => {
          // The host was away: the next start records it.
          if (!ok) v.recorded = false;
        });
      },
      onTime: (sample) => {
        const v = visitRef.current;
        if (v?.played) v.reporter.tick(sample);
      },
      onPause: (sample) => {
        const v = visitRef.current;
        if (v?.played) v.reporter.flush(sample);
      },
      onEnded: (sample) => {
        const v = visitRef.current;
        if (v?.played) v.reporter.flush(endedSample(sample));
      },
    }),
    [qc],
  );
}

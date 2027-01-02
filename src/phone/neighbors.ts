import type { FileRow } from "@/ipc/types";
import type { OpenFile } from "./ResultList";

/** 1 steps to the next file, -1 to the previous one. */
export type StepDir = 1 | -1;

/** What the library offers the open file: its loaded rows and a way to load more. */
export interface ResultsHandle {
  files: readonly FileRow[];
  /** True while a next page exists, even while one is loading. */
  hasMore: boolean;
  /** Fetches the next page; resolves with the whole flattened list after it. */
  loadMore(): Promise<readonly FileRow[]>;
  /** Its files start where they were left (Continue watching). */
  resume?: boolean;
}

/** The open file's row among the loaded results, or null when it is not there. */
export function rowOf(
  files: readonly FileRow[],
  current: OpenFile,
): FileRow | null {
  return (
    files.find(
      (f) => f.workspaceId === current.workspaceId && f.id === current.id,
    ) ?? null
  );
}

/**
 * The row beside `current` in the results. "more" means `current` is the last
 * loaded row and another page exists; null means there is nothing that way (or
 * `current` is not among the rows).
 */
export function neighborOf(
  files: readonly FileRow[],
  current: OpenFile,
  dir: StepDir,
  hasMore: boolean,
): FileRow | "more" | null {
  const i = files.findIndex(
    (f) => f.workspaceId === current.workspaceId && f.id === current.id,
  );
  if (i < 0) return null;
  const next = files[i + dir];
  if (next) return next;
  return dir === 1 && hasMore ? "more" : null;
}

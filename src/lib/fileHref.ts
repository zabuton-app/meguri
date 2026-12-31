// Builds the detail-route URL for a file. Centralizes the query-string layout
// so callers don't need to know whether `?` or `&` is the right separator and
// so flags (autoplay opt-out, initial seek, modal origin) compose safely.
export interface FileHrefOpts {
  /** Set to false to open the detail view paused (`?autoplay=0`). */
  autoplay?: boolean;
  /** Initial seek position in seconds (e.g. the playlist handing over). 0 is
   *  carried too: it asks for the start over a stored resume point. */
  t?: number;
  /** Origin marker for the modal-close fallback (e.g. "discover"). */
  from?: string;
  /** Discovery's serialized filter, carried so closing lands on the same queue. */
  filter?: string;
}

/** Navigation state that asks the detail view to play even when it already
 *  shows the file, where opening its URL again would change nothing. */
export const PLAY_NOW = { playNow: true } as const;

export function asksToPlay(state: unknown): boolean {
  return (state as Partial<typeof PLAY_NOW> | null)?.playNow === true;
}

export function fileHref(
  fileId: number,
  workspaceId: string,
  opts: FileHrefOpts = {},
): string {
  const params = new URLSearchParams();
  params.set("ws", workspaceId);
  if (opts.autoplay === false) params.set("autoplay", "0");
  if (opts.t != null && Number.isFinite(opts.t))
    params.set("t", String(opts.t));
  if (opts.from) params.set("from", opts.from);
  if (opts.filter) params.set("filter", opts.filter);
  return `/file/${fileId}?${params.toString()}`;
}

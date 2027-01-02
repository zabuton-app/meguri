// Previous and next in the detail view, for files opened from Home: the files
// of the module a file was opened from, as they were at that moment. Opening a
// file makes it the newest of "Recently opened", so following the live order
// would jump around.
import { useCallback, useEffect, useRef, useState } from "react";
import { matchPath, useLocation } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import type { MediaNav } from "@/components/MediaNavContext";
import type { FileRow } from "@/ipc/types";
import { mediaSortId } from "@/lib/mediaSortId";
import { HOME_ID } from "@shared/workspaceIds";

const noop = () => {};

/** A module's files are all loaded: there are no pages to ask for. */
function navOf(items: FileRow[]): MediaNav {
  return {
    items,
    listOffset: 0,
    fetchNextPage: noop,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchPreviousPage: noop,
    hasPreviousPage: false,
    isFetchingPreviousPage: false,
  };
}

const NO_NAV = navOf([]);

export function useHomeNav(): {
  nav: MediaNav;
  /** A card was used, which may be about to open its file. */
  touch: (file: FileRow, files: FileRow[]) => void;
} {
  const qc = useQueryClient();
  const { pathname, search } = useLocation();
  const [nav, setNav] = useState(NO_NAV);
  const touched = useRef<{ key: string; files: FileRow[] } | null>(null);
  const touch = useCallback((file: FileRow, files: FileRow[]) => {
    touched.current = { key: mediaSortId(file), files };
  }, []);

  // The file the route shows; null for any other.
  const id = matchPath("/file/:id", pathname)?.params.id;
  const workspaceId = new URLSearchParams(search).get("ws") ?? "";
  const shown = id ? mediaSortId({ workspaceId, id: Number(id) }) : null;

  useEffect(() => {
    if (!shown) return;
    const from = touched.current;
    // Any other way to a file (previous and next, History) leaves it alone.
    if (from?.key === shown) {
      touched.current = null;
      setNav(navOf(from.files));
    }
    return () => {
      // Opening it changed what was opened last, and watching it what is left
      // to watch. Not before it is left: the modules stay put behind it.
      void qc.invalidateQueries({ queryKey: ["files_search", HOME_ID] });
    };
  }, [shown, qc]);

  return { nav, touch };
}

// Opens the detail view of a file the OS asked the app to open ("Open with",
// #634). Main keeps the file until it is taken, so this asks on mount (a cold
// start, when main's event may have come before this listened) and again
// whenever main says another one arrived.
import { useEffect } from "react";
import { api, events } from "@/ipc/client";
import { fileHref } from "@/lib/fileHref";

/** `navigate` should be stable; a new one re-subscribes. */
export function useOpenedFileOpener(navigate: (to: string) => void): void {
  useEffect(() => {
    const take = () => {
      api.openedFileTake().then(
        (target) => {
          if (target) navigate(fileHref(target.fileId, target.workspaceId));
        },
        // The window is up already; there is nothing more to show.
        () => {},
      );
    };
    const unlisten = events.onFileOpened(take);
    take();
    return unlisten;
  }, [navigate]);
}

import { useEffect, useState, type ReactNode } from "react";
import type { WatchLaterMembership } from "@/hooks/useWatchLater";
import type { FileRow } from "@/ipc/types";
import { FileMenu } from "./FileMenu";

/** The menu a long press on a file opens: how to open it, and the menu itself
 *  to render. It has a history entry, so the phone's back button closes it
 *  rather than leaving the page. */
export function useFileMenu(
  watchLater: WatchLaterMembership,
): [open: (file: FileRow) => void, menu: ReactNode] {
  const [file, setFile] = useState<FileRow | null>(null);
  const open = (next: FileRow) => {
    history.pushState({ menu: true }, "");
    setFile(next);
  };
  const close = () => {
    setFile(null);
    history.back();
  };
  useEffect(() => {
    const onPop = () => setFile(null);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return [
    open,
    file && <FileMenu file={file} watchLater={watchLater} onClose={close} />,
  ];
}

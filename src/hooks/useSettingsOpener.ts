// Opens Settings on the tab the main process asks for (the tray's
// "Remote access is on" line, #815).
import { useEffect } from "react";
import { events } from "@/ipc/client";

/** `navigate` should be stable; a new one re-subscribes. */
export function useSettingsOpener(navigate: (to: string) => void): void {
  useEffect(
    () =>
      events.onSettingsOpen((tab) =>
        navigate(`/settings?tab=${encodeURIComponent(tab)}`),
      ),
    [navigate],
  );
}

// "Resume where you left off" is kept by this window, and a phone follows it: main keeps
// the last report for phones, as it does the theme.
import { useEffect } from "react";
import { api } from "@/ipc/client";
import { usePreferences } from "@/settings/PreferencesProvider";

export function useRemoteResumeReport(
  send: (enabled: boolean) => Promise<unknown> = api.remoteResumeReport,
): void {
  const { resumePlayback } = usePreferences();
  useEffect(() => {
    send(resumePlayback).catch(() => {});
  }, [resumePlayback, send]);
}

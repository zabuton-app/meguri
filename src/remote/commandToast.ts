// What the toast says when a paired phone controls this PC's playback (#851),
// so whoever is at the PC sees who did what.
import type { RemotePlaybackCommandEvent } from "@shared/ipc/schema";
import type { TFunc } from "@/i18n/I18nProvider";
import { formatDuration } from "@/lib/format";

export function commandToastText(
  { command, device }: RemotePlaybackCommandEvent,
  t: TFunc,
): { title: string; description: string } {
  const title = t("remote.controlledBy", { device });
  switch (command.type) {
    case "play_file":
      return { title, description: t("remote.didPlayFile") };
    case "play":
      return { title, description: t("remote.didPlay") };
    case "pause":
      return { title, description: t("remote.didPause") };
    case "seek":
      return {
        title,
        description: t("remote.didSeek", {
          time: formatDuration(command.position, {
            hours: true,
            fallback: "0:00",
          }),
        }),
      };
    case "volume":
      return {
        title,
        description: t("remote.didVolume", {
          n: Math.round(command.volume * 100),
        }),
      };
    case "muted":
      return {
        title,
        description: t(command.muted ? "remote.didMute" : "remote.didUnmute"),
      };
    case "previous":
      return { title, description: t("remote.didPrevious") };
    case "next":
      return { title, description: t("remote.didNext") };
  }
}

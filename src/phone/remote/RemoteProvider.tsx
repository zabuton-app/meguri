import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useI18n } from "@/i18n/I18nProvider";
import { useAudioActions } from "../player/audioContext";
import { getHostInfo, SEND_NETWORK_MODE, sendPlayback } from "./hostRemote";
import { RemoteContext, type RemoteValue } from "./remoteContext";
import { RemoteScreen } from "./RemoteScreen";
import { PLAYBACK_KEY } from "./usePlaybackView";

/** The remote's state for the page, and its screen while it is open. */
export function RemoteProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const hostQuery = useQuery({
    queryKey: ["host_get"],
    queryFn: getHostInfo,
    // The switch can change on the PC at any time; looked at again when the
    // page comes back, and its 404 (an older host) is not retried.
    refetchOnWindowFocus: "always",
    retry: false,
  });
  const host = hostQuery.data ?? null;
  const { pause: pauseAudio } = useAudioActions();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(false);
  const { mutate: play } = useMutation({
    mutationFn: sendPlayback,
    networkMode: SEND_NETWORK_MODE,
    onSettled: () => void qc.invalidateQueries({ queryKey: PLAYBACK_KEY }),
  });

  const playOnPc = useCallback<RemoteValue["playOnPc"]>(
    (file, position) => {
      // One thing sounds at a time: the phone's own audio, if any, stops.
      pauseAudio();
      play({ type: "play_file", file, position });
      setActive(true);
      setOpen(true);
    },
    [play, pauseAudio],
  );
  const value = useMemo<RemoteValue>(
    () => ({
      host,
      hostName: host?.name || t("phone.remote.pc"),
      playOnPc,
      openRemote: () => setOpen(true),
      active,
    }),
    [host, t, playOnPc, active],
  );

  return (
    <RemoteContext.Provider value={value}>
      {children}
      {open && <RemoteScreen onClose={() => setOpen(false)} />}
    </RemoteContext.Provider>
  );
}

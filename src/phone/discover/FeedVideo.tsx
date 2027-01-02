import { useEffect, useRef, useState } from "react";
import { mediaSrcOf } from "@/lib/mediaSrc";
import { hasThumbFile, thumbUrl } from "@/lib/thumbUrl";
import type { FileRow } from "@/ipc/types";
import { useAudioActions } from "../player/audioContext";

/** The video on screen, playing by itself and over again. A preview: what
 *  cannot be played leaves the slide's thumbnail. */
export function FeedVideo({
  file,
  muted,
  onSoundRefused,
  positionRef,
}: {
  file: FileRow;
  muted: boolean;
  /** The browser only plays this one without sound. */
  onSoundRefused: () => void;
  /** Kept at where it is, in seconds, for the file view to carry on from. */
  positionRef: { current: number | undefined };
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);

  // One thing sounds at a time, as in the file view.
  const { pause } = useAudioActions();
  useEffect(() => {
    if (!muted) pause();
  }, [muted, pause]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let live = true;
    el.play().catch((e: unknown) => {
      // Sound needs a tap on some browsers, for each video anew. Other
      // rejections (the slide is gone, the file cannot be played) do not.
      if (!live || el.muted || (e as Error | null)?.name !== "NotAllowedError")
        return;
      el.muted = true;
      onSoundRefused();
      void el.play().catch(() => {});
    });
    return () => {
      live = false;
      // Off the page an element may go on loading, and the host converting.
      el.pause();
      el.removeAttribute("src");
      el.load();
    };
  }, [onSoundRefused]);

  if (failed) return null;
  return (
    <video
      ref={ref}
      src={mediaSrcOf(location.origin, file.workspaceId, file.id)}
      poster={
        (hasThumbFile(file) &&
          thumbUrl(location.origin, file.workspaceId, file.id)) ||
        undefined
      }
      muted={muted}
      loop
      playsInline
      onTimeUpdate={(e) => {
        positionRef.current = e.currentTarget.currentTime;
      }}
      onError={() => setFailed(true)}
      className="absolute inset-0 h-full w-full object-contain"
    />
  );
}

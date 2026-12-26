// The phone's one <audio> element. It sits above the library and the file
// view, so audio plays on when the file closes or the workspace changes.
//
// Not the desktop's AudioPlayerProvider: that one records plays and resume
// points, which a phone may not write on the host.
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { FileRow } from "@/ipc/types";
import { useMediaSession } from "@/hooks/useMediaSession";
import { mediaSrcOf } from "@/lib/mediaSrc";
import { fileNameOf, folderPathOf } from "@/lib/relPath";
import { hasThumbFile, thumbUrl } from "@/lib/thumbUrl";
import {
  AudioActionsContext,
  LoadedAudioContext,
  type AudioActions,
  type Stepper,
} from "./audioContext";
import { playElement, usePlayer } from "./usePlayer";
import { connectAnalyser } from "./Visualizer";

export function AudioProvider({ children }: { children: ReactNode }) {
  // A new object for every open(), so opening the loaded file again plays it.
  const [opened, setOpened] = useState<{ file: FileRow; play: boolean } | null>(
    null,
  );
  const [stepper, setStepperState] = useState<Stepper | null>(null);
  const file = opened?.file ?? null;
  // The file's own workspace is in the URL, so it outlives a switch.
  const player = usePlayer({
    src: file ? mediaSrcOf(location.origin, file.workspaceId, file.id) : "",
    remuxed: false,
    duration: file?.duration ?? null,
  });

  const elRef = useRef<HTMLAudioElement | null>(null);
  const graphRef = useRef<ReturnType<typeof connectAnalyser>>(null);
  const { ref: playerRef } = player;
  const ref = useCallback(
    (el: HTMLAudioElement | null) => {
      elRef.current = el;
      playerRef(el);
      if (!el) {
        // A graph belongs to its element.
        void graphRef.current?.ctx.close().catch(() => {});
        graphRef.current = null;
      }
    },
    [playerRef],
  );

  // Once the element has the file's src. A layout effect, so that it still
  // runs within the tap that opened the file: iOS asks for one.
  useLayoutEffect(() => {
    if (opened?.play && elRef.current) playElement(elRef.current);
  }, [opened]);

  const actions = useMemo<AudioActions>(
    () => ({
      open: (next, play = true) => setOpened({ file: next, play }),
      pause: () => elRef.current?.pause(),
      // Taking the element off the page is what stops it.
      close: () => setOpened(null),
      setStepper: (step) => setStepperState(() => step),
      ensureAnalyser: () => {
        if (!graphRef.current && elRef.current)
          graphRef.current = connectAnalyser(elRef.current);
        return graphRef.current?.analyser ?? null;
      },
    }),
    [],
  );

  // The lock screen and the media notification (#890).
  useMediaSession(
    file
      ? {
          title: fileNameOf(file.relPath),
          artist: folderPathOf(file.relPath),
          artwork: hasThumbFile(file)
            ? thumbUrl(location.origin, file.workspaceId, file.id)
            : null,
          playing: player.playing,
          duration: player.duration,
          position: () => player.position,
        }
      : null,
    {
      play: () => player.play(),
      pause: () => player.pause(),
      seekTo: (sec) => player.seek(sec),
      previous: stepper ? () => stepper(-1, player.playing) : undefined,
      next: stepper ? () => stepper(1, player.playing) : undefined,
    },
  );

  return (
    <AudioActionsContext.Provider value={actions}>
      <LoadedAudioContext.Provider value={{ file, player }}>
        {children}
        {file && <audio ref={ref} src={player.src} preload="metadata" />}
      </LoadedAudioContext.Provider>
    </AudioActionsContext.Provider>
  );
}

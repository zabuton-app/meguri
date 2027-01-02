// The phone's one <audio> element. It sits above the library and the file
// view, so audio plays on when the file closes or the workspace changes.
//
// Not the desktop's AudioPlayerProvider, which reads the lists again while a
// file is open (see recording.ts).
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
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { mediaSrcOf } from "@/lib/mediaSrc";
import { fileNameOf, folderPathOf } from "@/lib/relPath";
import { hasThumbFile, thumbUrl } from "@/lib/thumbUrl";
import {
  AudioActionsContext,
  LoadedAudioContext,
  type AudioActions,
  type Stepper,
} from "./audioContext";
import { connectAnalyser } from "./analyser";
import { useSpectrumChoice } from "./spectrumChoice";
import { playElement, usePlayer } from "./usePlayer";
import { usePlayRecording } from "../recording";

export function AudioProvider({ children }: { children: ReactNode }) {
  // A new object for every open(), so opening the loaded file again plays it.
  const [opened, setOpened] = useState<{
    file: FileRow;
    play: boolean;
    startAt?: number;
  } | null>(null);
  const [stepper, setStepperState] = useState<Stepper | null>(null);
  const file = opened?.file ?? null;
  // The file's own workspace is in the URL, so it outlives a switch.
  const report = usePlayRecording(file);
  const player = usePlayer({
    src: file ? mediaSrcOf(location.origin, file.workspaceId, file.id) : "",
    remuxed: false,
    duration: file?.duration ?? null,
    startAt: opened?.startAt,
    report,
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
        graphRef.current?.close();
        graphRef.current = null;
      }
    },
    [playerRef],
  );

  const ensureAnalyser = useCallback(() => {
    if (!graphRef.current && elRef.current)
      graphRef.current = connectAnalyser(elRef.current);
    return graphRef.current?.analyser ?? null;
  }, []);

  // With the spectrum off, the element stays out of Web Audio and plays
  // natively. A layout effect, so that opening a file or picking a pattern
  // builds the context within its tap: iOS starts one only from a tap.
  const [spectrum, setSpectrum] = useSpectrumChoice();
  const reducedMotion = usePrefersReducedMotion();
  const drawn = spectrum !== null && !reducedMotion;
  useLayoutEffect(() => {
    if (opened && drawn) ensureAnalyser();
  }, [opened, drawn, ensureAnalyser]);

  // Once the element has the file's src. A layout effect, so that it still
  // runs within the tap that opened the file: iOS asks for one.
  useLayoutEffect(() => {
    if (opened?.play && elRef.current) playElement(elRef.current);
  }, [opened]);

  const actions = useMemo<AudioActions>(
    () => ({
      open: (next, play = true, startAt) =>
        setOpened({ file: next, play, startAt }),
      pause: () => elRef.current?.pause(),
      // Taking the element off the page is what stops it.
      close: () => setOpened(null),
      setStepper: (step) => setStepperState(() => step),
      ensureAnalyser,
      setSpectrum,
    }),
    [ensureAnalyser, setSpectrum],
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
          playbackRate: () => player.speed,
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
      <LoadedAudioContext.Provider value={{ file, player, spectrum }}>
        {children}
        {file && <audio ref={ref} src={player.src} preload="metadata" />}
      </LoadedAudioContext.Provider>
    </AudioActionsContext.Provider>
  );
}

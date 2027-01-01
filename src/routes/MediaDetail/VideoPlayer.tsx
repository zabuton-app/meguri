import { useQuery } from "@tanstack/react-query";
import {
  SUBTITLE_WINDOW_SECONDS,
  isTextSubtitle,
  sameSubtitleLanguage,
  type EmbeddedTrack,
} from "@shared/embeddedSubtitles";
import {
  AUTO_SUBTITLE,
  SUBTITLES_OFF,
  readSubtitlePreference,
  saveSubtitlePreference,
} from "@/lib/subtitlePreference";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  Bookmark,
  BookmarkCheck,
  Camera,
  ExternalLink,
  Maximize,
  Pause,
  Play,
  RotateCcw,
  Shrink,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { api } from "@/ipc/client";
import type { SceneBookmark } from "@/ipc/types";
import { findNearestBookmark } from "@/lib/bookmarks";
import log from "@/lib/logger";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  bumpVolume,
  setVolume,
  syncFromElement,
  toggleMuted,
  useVolume,
  VOLUME_EPSILON,
  VOLUME_STEP,
} from "@/hooks/useVolume";
import { matchAny, type NavBinding } from "@/settings/keybindings";
import type { TFunc } from "@/i18n/I18nProvider";
import { VideoElement } from "@/video/VideoElement";
import {
  VideoGradeOverlay,
  type VideoAdjustmentsPanel,
} from "@/video/VideoGradeOverlay";
import { isSameSource } from "@/video/videoHandOff";
import { TrackPanel, type SubtitleStatus } from "./TrackPanel";
import { SpeedMenu } from "@/components/SpeedMenu";
import {
  NORMAL_SPEED,
  PLAYBACK_SPEEDS,
  speedKeyStep,
  stepSpeed,
} from "@/lib/playbackSpeed";
import { CTRL_BUTTON_CLASS } from "./controlBar";
import { useVideoZoom } from "./useVideoZoom";
import { useSubtitleDrag } from "./useSubtitleDrag";
import {
  isForcedVideoPreview,
  previewAudioTrackOf,
  streamOffsetOf,
  withPreviewAudioTrack,
  withStreamSeek,
  withVideoPreview,
} from "@/lib/mediaSrc";
import {
  isFatalMediaError,
  MEDIA_ERR_ABORTED,
  MEDIA_ERR_NETWORK,
  MEDIA_ERR_SRC_NOT_SUPPORTED,
} from "@/lib/mediaError";
import { usePlaybackPosition } from "@/hooks/usePlaybackPosition";
import { useFileShellActions } from "@/hooks/useFileShellActions";
import {
  endedSample,
  POSITION_SEEK_INTERVAL_MS,
  type PositionSample,
} from "@/lib/positionReporter";
import { fmtTime } from "./utils";
import { DEFAULT_AUDIO_TRACK } from "@shared/playbackTracks";
import { isLayerOnTop, isTyping } from "@/lib/keyTarget";
import { isRemoteId } from "@/lib/remote";

// readyState at which metadata is in (HTMLMediaElement.HAVE_METADATA), as a
// plain number: the constant lives on a global jsdom does not provide.
const HAVE_METADATA = 1;

// Delay before the one automatic reload after a network error: an immediate
// retry in the same tick would likely hit the same connection-slot starvation
// (frame previews holding the origin's sockets) that caused the failure.
const NETWORK_RETRY_DELAY_MS = 300;

/**
 * The shortest gap between two re-serves of a streamed file. A held arrow key
 * repeats ~30 times a second, and each press on that path spawns a fresh ffmpeg
 * and calls `load()`, which leaves the element paused with the previous `play()`
 * aborted by the next one — that is how holding a key used to end in a stopped
 * video that had not moved. Seeks the element can do by itself cost nothing and
 * are not rate-limited at all, so those stay as immediate as they ever were.
 */
const STREAM_SEEK_INTERVAL_MS = 350;

/**
 * How long after the last press a run is considered over. Until then the next
 * press is measured from the second the run reached, not from the position the
 * element has got round to reporting.
 */
const SEEK_RUN_IDLE_MS = 500;

/** Close enough to the target to call a seek finished. */
const SEEK_SETTLED_SEC = 0.05;

export interface PlayerHandle {
  seek: (t: number) => void;
  play: () => void;
  pause: () => void;
  /** Play/pause from outside the player's own chrome (the playlist control bar). */
  togglePlay: () => void;
  /**
   * Current position in seconds, or null until the file's metadata has loaded
   * (there is no position to speak of yet, and 0 would be indistinguishable
   * from a file wound back to its start). This is the *real* time in the
   * file, not the element's own `currentTime`: a remuxed stream starts at
   * whatever second the server was asked for, so the two differ by that
   * offset. While the seek bar is being dragged this reports where the drag
   * is headed, which is what the user means by "here" at that moment.
   */
  currentTime: () => number | null;
  /** Whether playback has run to the end of the file. */
  ended: () => boolean;
  /** The playback speed (#280), 1 at normal speed. */
  playbackRate: () => number;
}

/**
 * Whether the player takes its window-level keyboard shortcuts (default true).
 * Off where the host owns those keys: Discovery pages its slides with the
 * arrows, and Space belongs to whichever of its buttons has focus. The paging
 * chords only matter while the shortcuts are on, so the two are tied: a host
 * that keeps them must say which chords to yield, and one that turns them off
 * has nothing to pass (#401).
 */
type PlayerKeyboard =
  | {
      shortcuts?: true;
      /** Active paging chords; the player yields these keys so they don't also seek. */
      navKeys: NavBinding;
    }
  | { shortcuts: false; navKeys?: undefined };

export const VideoPlayer = forwardRef<
  PlayerHandle,
  {
    id: number;
    src: string;
    duration: number | null;
    width: number | null;
    height: number | null;
    mediaBase: string;
    wsId: string;
    /** Initial seek position in seconds (0 = start). Applied once on load. */
    startAt: number;
    /**
     * Whether the media server remuxes this file (see `isRemuxedVideo`). Such a
     * file is loaded from `startAt` straight away rather than from the top and
     * seeked once its metadata is in: that seek re-serves it from `?t=`, a
     * second ffmpeg run on top of the one already started (#400). Leave it off
     * when unsure — the file then takes the slower path that works for all.
     */
    remuxed?: boolean;
    /** Whether the video should start playing automatically (default true). */
    autoplay?: boolean;
    /** Reopen the stream once at its position after a network error mid-playback. */
    reopenOnNetworkError?: boolean;
    /**
     * Reload the file once as the H.264 preview when this machine cannot
     * decode it (see `switchesToPreview`): HEVC plays only where there is a
     * hardware decoder, which only the failure tells (#413).
     */
    fallbackToPreview?: boolean;
    /**
     * Whether playing here moves the file's resume point (default true). Off
     * for Discovery's in-place preview: sampling a file there must not replace
     * the place it was left at.
     */
    recordPosition?: boolean;
    /**
     * Whether starting playback here counts as a play (default true): a row in
     * the play history, and the file leaves Watch Later; onPlayed fires only
     * then. Off for Discovery's in-place preview (#398), which samples a file
     * rather than watches it. A host adopting a handed-over element takes the
     * previous host's play as recorded, so no host with this off hands off.
     */
    recordPlay?: boolean;
    audioTracks?: Pick<EmbeddedTrack, "title" | "language">[];
    subtitleTracks?: EmbeddedTrack[];
    subtitleAudioLanguage?: string;
    subtitleKey?: string;
    /** The detail view's side panel for the SDR adjustment controls; absent
     *  where adjustments are not offered. */
    videoAdjustments?: VideoAdjustmentsPanel;
    /**
     * Element to fullscreen instead of the player itself (e.g. the whole modal,
     * YouTube-style: the video fills the screen and the rest scrolls below it).
     */
    fullscreenTargetRef?: React.RefObject<HTMLDivElement | null>;
    /**
     * User-curated bookmarks for this file (drives the toggle button state).
     * Omitted by the playlist player, which shows no editing affordances; the
     * bookmark button is then not rendered at all.
     */
    bookmarks?: SceneBookmark[];
    /** True while a bookmark mutation is in flight; the toggle button is disabled until it resolves. */
    bookmarkPending?: boolean;
    onAddBookmark?: (sec: number) => void;
    onRemoveBookmark?: (bookmarkId: number) => void;
    /** True while a frame export is in flight; the button is disabled until it resolves. */
    exportPending?: boolean;
    /**
     * Export the frame at `sec` as a still image (opens a native save dialog).
     * Omitted by the playlist player; the export button is then not rendered.
     */
    onExportFrame?: (sec: number) => void;
    onNativeDuration: (d: number | null) => void;
    /** Fired once per loaded file, when playback first starts and the play is
     *  recorded: never with `recordPlay` off. Callers update what a recorded
     *  play changes (the play-sorted lists, Watch Later). */
    onPlayed: () => void;
    /** Fires on every play (not just the first), so the caller can enforce
     *  audio/video exclusivity. Distinct from onPlayed, which fires once per file. */
    onPlaybackStart?: () => void;
    /** Fired when the media plays through to its end (drives playlist auto-advance). */
    onEnded?: () => void;
    /** Mirrors the play/pause state out to an external control bar. */
    onPlayingChange?: (playing: boolean) => void;
    /**
     * The position or speed moved other than by playing on: a seek landed, the
     * speed changed, or a new source loaded. For the OS media controls (#771),
     * which run the clock on from the last position they were given.
     */
    onTimingChange?: () => void;
    /** Reports playback position without requiring the caller to poll the player. */
    onPositionChange?: (position: number) => void;
    /**
     * Draw the video only. The playlist player supplies its own control bar, so
     * this suppresses both of this player's own surfaces — the paused-state
     * centre play button and the bottom control bar — which would otherwise
     * appear on top of it the moment playback pauses.
     */
    chromeless?: boolean;
    /**
     * Whether the picture can be zoomed and panned (#637): Ctrl+wheel, the
     * zoom buttons in the control bar, and a drag while zoomed in. The detail
     * view only; ignored when `chromeless`.
     */
    zoomable?: boolean;
    /**
     * Fired instead of rendering the built-in error panel when playback fails
     * for good. The playlist player uses this to skip to the next item; the
     * panel's "open externally" escape hatch would be a manual affordance the
     * full-screen player must not show.
     */
    onFatalError?: (message: string) => void;
    t: TFunc;
  } & PlayerKeyboard
>(function VideoPlayer(
  {
    id,
    src,
    duration,
    width,
    height,
    mediaBase,
    wsId,
    startAt,
    remuxed = false,
    autoplay = true,
    reopenOnNetworkError = false,
    fallbackToPreview = false,
    recordPosition = true,
    recordPlay = true,
    shortcuts = true,
    audioTracks,
    subtitleTracks,
    subtitleAudioLanguage = "",
    subtitleKey,
    videoAdjustments,
    navKeys,
    fullscreenTargetRef,
    bookmarks,
    bookmarkPending,
    onAddBookmark,
    onRemoveBookmark,
    exportPending,
    onExportFrame,
    onNativeDuration,
    onPlayed,
    onPlaybackStart,
    onEnded,
    onPlayingChange,
    onTimingChange,
    onPositionChange,
    onFatalError,
    chromeless = false,
    zoomable = false,
    t,
  },
  handleRef,
) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  // The room the captions can be dragged around in.
  const captionAreaRef = useRef<HTMLDivElement>(null);
  const captionDrag = useSubtitleDrag(captionAreaRef);
  const shell = useFileShellActions();
  const [error, setError] = useState<string | null>(null);
  // For stream playback, the start second begun on the server side via ?t.
  const [offset, setOffset] = useState(0);
  // Current playback position for display (seconds).
  const [position, setPosition] = useState(0);
  const reportPosition = (next: number) => {
    setPosition(next);
    onPositionChange?.(next);
  };
  const [playing, setPlaying] = useState(false);
  const [audioTrack, setAudioTrack] = useState(DEFAULT_AUDIO_TRACK);
  const [trackUnavailable, setTrackUnavailable] = useState(false);
  const pendingAudio = useRef<{
    track: number;
    at: number;
    resume: boolean;
  } | null>(null);

  const [loaded, setLoaded] = useState(false);
  const zoom = useVideoZoom({
    // Off on the error screen, which unmounts the stage.
    enabled: zoomable && !chromeless && error == null,
    loaded,
    stageRef: wrapRef,
    videoRef: ref,
  });
  // Whether this player is currently the fullscreen element (used to drop the max-height cap).
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [subtitle, setSubtitle] = useState(() =>
    readSubtitlePreference(subtitleKey),
  );
  // A track chosen in the player is the audio that plays, whatever the caller
  // could infer from the metadata alone.
  const audioLanguage =
    audioTrack === DEFAULT_AUDIO_TRACK
      ? subtitleAudioLanguage
      : (audioTracks?.[audioTrack]?.language ?? "");
  const autoSubtitle =
    subtitleTracks?.findIndex(
      (track) =>
        isTextSubtitle(track.codec) &&
        sameSubtitleLanguage(audioLanguage, track.language),
    ) ?? SUBTITLES_OFF;
  const chosenSubtitle = subtitle === AUTO_SUBTITLE ? autoSubtitle : subtitle;
  const showSubtitles = !chromeless;
  // Only a text track can be shown; a saved bitmap track counts as off.
  const subtitlesOn =
    showSubtitles &&
    chosenSubtitle >= 0 &&
    isTextSubtitle(subtitleTracks?.[chosenSubtitle]?.codec ?? "");
  const subtitleWindow =
    Math.floor(Math.max(0, position) / SUBTITLE_WINDOW_SECONDS) *
    SUBTITLE_WINDOW_SECONDS;
  const subtitleQuery = useQuery({
    queryKey: ["file_subtitles", wsId, id, chosenSubtitle, subtitleWindow],
    queryFn: () => api.fileSubtitles(id, wsId, chosenSubtitle, subtitleWindow),
    enabled: subtitlesOn,
    staleTime: Infinity,
    retry: false,
    placeholderData: (previous, query) =>
      query?.queryKey[1] === wsId &&
      query.queryKey[2] === id &&
      query.queryKey[3] === chosenSubtitle
        ? previous
        : undefined,
  });
  const caption =
    showSubtitles && chosenSubtitle >= 0
      ? subtitleQuery.data
          ?.filter((cue) => cue.start <= position && position < cue.end)
          .map((cue) => cue.text)
          .join("\n")
      : undefined;
  // Shown on the audio and subtitles button. Loading only while there is
  // nothing to show yet: not between cue windows, where the last cues stay.
  const subtitleStatus: SubtitleStatus = !showSubtitles
    ? "idle"
    : subtitleQuery.isError
      ? "error"
      : subtitleQuery.isFetching && !subtitleQuery.isPlaceholderData && !caption
        ? "loading"
        : "idle";
  // Volume lives outside this component so the playlist chrome and the detail
  // view stay in step (see hooks/useVolume.ts).
  const { volume, muted } = useVolume();
  // Total duration obtained natively (only when finite).
  const [nativeDur, setNativeDur] = useState<number | null>(null);
  // Hover position on the seek bar {ratio: 0..1, t: seconds}. Positioning uses % to be invariant to CSS zoom.
  const [hover, setHover] = useState<{ ratio: number; t: number } | null>(null);
  // Temporary display position while dragging (seconds).
  const [scrub, setScrub] = useState<number | null>(null);

  // Total duration: prefer the DB duration (valid even for streams), otherwise the native value.
  const total = duration && duration > 0 ? duration : (nativeDur ?? undefined);
  // Display position (scrub while dragging).
  const displayPos = scrub ?? position;

  /**
   * The second the current run of seek presses has reached, before the element
   * has been told about it. Presses measure from here rather than from
   * `position`, which only moves when a `timeupdate` arrives: presses that
   * outrun that event would all measure from the same second and collapse into
   * a single step, which is how a held key used to stop making progress.
   */
  const seekTargetRef = useRef<number | null>(null);
  const seekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** When the stream was last re-served, so a held key cannot do it 30×/s. */
  const lastStreamSeekRef = useRef(0);
  /** A seek asked for before there was any media to seek (see `seek`). */
  const deferredSeekRef = useRef<number | null>(null);
  /** Whether this source has reported its metadata yet. */
  const haveMetadataRef = useRef(false);

  // Keep the latest values for keyboard handling (referenced through the listener's closure).
  const posRef = useRef(0);
  const totalRef = useRef<number | undefined>(undefined);
  // Sync the latest values into refs (written after commit, not during render). Syncing every commit is equivalent to before.
  useEffect(() => {
    posRef.current = displayPos;
    totalRef.current = total;
  });

  // Playback speed, for this file only (#280): it goes back to normal when the
  // file changes. Assigned on every load too, as a new source (a stream
  // reopened at another second) starts the element at normal speed again.
  const [speed, setSpeed] = useState(NORMAL_SPEED);
  const speedRef = useRef(speed);
  // Read through a ref, like onPlayingChange below: a host passing an inline
  // closure must not re-run the effects that call it.
  const onTimingChangeRef = useRef(onTimingChange);
  useEffect(() => {
    onTimingChangeRef.current = onTimingChange;
  });
  // Bumped where the element's time jumps (a seek landed, a source loaded);
  // reported after the commit, once `posRef` holds the new position.
  const [timingTick, setTimingTick] = useState(0);
  useEffect(() => {
    speedRef.current = speed;
    const v = ref.current;
    if (v && v.playbackRate !== speed) v.playbackRate = speed;
    onTimingChangeRef.current?.();
  }, [speed]);
  useEffect(() => {
    if (timingTick > 0) onTimingChangeRef.current?.();
  }, [timingTick]);

  // Push the shared volume onto the element. Assigning only when the value
  // actually differs is what stops this from ping-ponging with the
  // `volumechange` handler below, which feeds the element's value back in.
  // This covers changes to the value; a *new* element (the error screen's
  // reload swaps one in) is caught by onLoadedMetadata instead.
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (Math.abs(v.volume - volume) > VOLUME_EPSILON) v.volume = volume;
    if (v.muted !== muted) v.muted = muted;
  }, [volume, muted]);

  // Throttle preview fetching (limit ffmpeg launches to ~10 times/sec).
  const desiredRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const draggingRef = useRef(false);
  const [previewT, setPreviewT] = useState<number | null>(null);
  // Ensures the initial seek (startAt) is applied only once per loaded file.
  const appliedStartRef = useRef(false);
  // One automatic reload per loaded file after a network error (transient
  // starvation right after opening; see onError).
  const netRetriedRef = useRef(false);
  // Pending automatic-reload timer, so unmount/file switch can cancel it.
  const retryTimerRef = useRef<number | null>(null);
  // Fire onPlayed only on the first play of each loaded file (not on every pause/resume).
  const playedRef = useRef(false);
  // Where playback stands, for the resume point (see usePlaybackPosition).
  const playbackPosition = usePlaybackPosition(wsId, id, recordPosition);
  /**
   * The element's position in the file, or null while it has none to give
   * (nothing loaded, or a stream being re-served from a new second). Read off
   * the element, not the `offset` state: an event can arrive before the render
   * that follows a re-serve, and the `?t=` in the element's own src is the
   * truth at that moment.
   */
  const sampleOf = (v: HTMLVideoElement): PositionSample | null => {
    if (v.readyState < HAVE_METADATA) return null;
    const dur = totalRef.current;
    return {
      position: streamOffsetOf(v.getAttribute("src")) + v.currentTime,
      duration: dur != null && dur > 0 ? dur : null,
    };
  };

  // Quantize frame times (round to at most ~200 distinct values across the bar for cache efficiency).
  const step = total ? Math.max(1, Math.round(total / 200)) : 1;
  const quantize = (t: number) => Math.round(t / step) * step;

  const startTimer = () => {
    if (timerRef.current != null) return;
    timerRef.current = window.setInterval(() => {
      if (desiredRef.current != null) setPreviewT(desiredRef.current);
    }, 100);
  };
  const stopTimer = () => {
    if (timerRef.current != null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const cancelQueuedSeek = () => {
    if (seekTimerRef.current != null) {
      clearTimeout(seekTimerRef.current);
      seekTimerRef.current = null;
    }
    if (runIdleTimerRef.current != null) {
      clearTimeout(runIdleTimerRef.current);
      runIdleTimerRef.current = null;
    }
    seekTargetRef.current = null;
  };

  // Reset all per-file playback state. Shared by the [id, src] change effect
  // and the reload button on the error screen. Deliberately leaves `playedRef`
  // alone: reloading the same file must not re-fire onPlayed.
  const resetPlaybackState = () => {
    setAudioTrack(DEFAULT_AUDIO_TRACK);
    setTrackUnavailable(false);
    pendingAudio.current = null;
    setSubtitle(readSubtitlePreference(subtitleKey));
    setError(null);
    setOffset(0);
    reportPosition(0);
    setPlaying(false);
    setLoaded(false);
    zoom.reset();
    setNativeDur(null);
    setHover(null);
    setScrub(null);
    cancelQueuedSeek();
    deferredSeekRef.current = null;
    haveMetadataRef.current = false;
    appliedStartRef.current = false;
    netRetriedRef.current = false;
    if (retryTimerRef.current != null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  };

  // Set by VideoElement: the element it attached and whether that element was
  // adopted from a hand-off (see videoHandOff.ts). Kept, not consumed — the
  // effect below runs again under StrictMode and has to reach the same answer.
  const attachedRef = useRef<{ el: HTMLVideoElement; adopted: boolean } | null>(
    null,
  );
  const onAttach = useCallback((el: HTMLVideoElement, adopted: boolean) => {
    attachedRef.current = { el, adopted };
  }, []);

  const restartPreview = (
    v: HTMLVideoElement,
    nextSrc: string,
    at: number,
    resume: boolean,
  ) => {
    const next = withStreamSeek(nextSrc, at, true);
    haveMetadataRef.current = false;
    appliedStartRef.current = true;
    setLoaded(false);
    setOffset(streamOffsetOf(next));
    reportPosition(streamOffsetOf(next));
    v.autoplay = resume;
    v.src = next;
    v.load();
    if (resume) void v.play().catch(() => {});
  };

  const chooseAudioTrack = (index: number) => {
    const v = ref.current;
    if (!v || !haveMetadataRef.current || index === audioTrack) return;
    const source = v.getAttribute("src") ?? src;
    const at = streamOffsetOf(source) + v.currentTime;
    cancelQueuedSeek();
    if (retryTimerRef.current != null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    netRetriedRef.current = false;
    pendingAudio.current = { track: audioTrack, at, resume: !v.paused };
    setTrackUnavailable(false);
    setAudioTrack(index);
    restartPreview(v, withPreviewAudioTrack(source, index), at, !v.paused);
  };

  /**
   * Reload a file this machine cannot decode as the preview, from where it
   * stood and keeping play or pause; the volume and speed are applied again
   * when it loads. Once per file: the preview carries its parameter in the
   * element's src, so a preview that fails too (a host that ignores the
   * parameter) shows its error. Returns whether it switched.
   */
  const switchToPreview = (v: HTMLVideoElement): boolean => {
    const source = v.getAttribute("src") ?? src;
    if (!fallbackToPreview || !source || isForcedVideoPreview(source))
      return false;
    // Before the metadata, the start position and any seek asked for are
    // still owed: the preview starts there instead.
    const at = haveMetadataRef.current
      ? streamOffsetOf(source) + v.currentTime
      : (deferredSeekRef.current ??
        (appliedStartRef.current ? streamOffsetOf(source) : startAt));
    const resume = !v.paused || (v.autoplay && v.played.length === 0);
    log.info("video not decoded here, switching to the preview", { src });
    cancelQueuedSeek();
    deferredSeekRef.current = null;
    if (retryTimerRef.current != null) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    netRetriedRef.current = false;
    restartPreview(v, withVideoPreview(source), at, resume);
    return true;
  };

  /** Map a MediaError to the message shown, or handle the transient cases.
   *  Shared by the element's `error` event and adoption (an element that
   *  failed while parked has no event left to deliver). */
  const handleElementError = (v: HTMLVideoElement) => {
    const code = v.error?.code;
    // MEDIA_ERR_ABORTED fires on normal load interruptions (src swap /
    // load() during seek), not on unplayable media — never fatal, and
    // not worth an error-level log entry either.
    if (code === MEDIA_ERR_ABORTED) {
      log.debug("video load aborted", { src });
      return;
    }
    const fallback = pendingAudio.current;
    if (fallback) {
      pendingAudio.current = null;
      setAudioTrack(fallback.track);
      setTrackUnavailable(true);
      restartPreview(
        v,
        withPreviewAudioTrack(v.getAttribute("src") ?? src, fallback.track),
        fallback.at,
        fallback.resume,
      );
      return;
    }
    if (code === MEDIA_ERR_SRC_NOT_SUPPORTED && switchToPreview(v)) return;
    log.error("video error", {
      src,
      currentSrc: v.currentSrc,
      networkState: v.networkState,
      code,
    });
    // The server can end a video preview that stopped reading while another
    // preview waits for its slot. Reopen it once where it stopped; a reopen
    // that loads restores the retry (see onLoadedMetadata).
    if (
      code === MEDIA_ERR_NETWORK &&
      (reopenOnNetworkError || isForcedVideoPreview(v.getAttribute("src"))) &&
      haveMetadataRef.current &&
      !netRetriedRef.current
    ) {
      netRetriedRef.current = true;
      const source = v.getAttribute("src") ?? src;
      const at = streamOffsetOf(source) + v.currentTime;
      const resume = !v.paused;
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        if (ref.current === v && v.error) restartPreview(v, source, at, resume);
      }, NETWORK_RETRY_DELAY_MS);
      return;
    }
    // A network error right after opening is often transient (the media
    // request can be starved while frame previews hold the origin's
    // connection slots) — reload once before surfacing the error. Only
    // before metadata has loaded: a mid-playback load() would silently
    // rewind Range-served files to the start.
    // Through the ref, not `loaded`: on the adoption path this runs in the
    // same effect that just set `loaded`, which the closure still sees as false.
    if (
      code === MEDIA_ERR_NETWORK &&
      !haveMetadataRef.current &&
      !netRetriedRef.current
    ) {
      netRetriedRef.current = true;
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null;
        const cur = ref.current;
        if (!cur) return;
        // The element may have recovered on its own while the delay
        // elapsed — a forced load() would needlessly restart playback.
        if (cur.readyState >= cur.HAVE_METADATA) return;
        cur.load();
        // Reloading must not change playback intent: only resume when
        // the player was asked to autoplay in the first place.
        if (autoplay) void cur.play().catch(() => {});
      }, NETWORK_RETRY_DELAY_MS);
      return;
    }
    const map: Record<number, string> = {
      1: t("player.errAborted"),
      2: t("player.errNetwork"),
      3: t("player.errDecode"),
      4: t("player.errSrcNotSupported"),
    };
    setError(
      code
        ? (map[code] ?? t("player.errCode", { code }))
        : t("player.errUnknown"),
    );
  };

  /**
   * Pick up an element handed over already loaded (see videoHandOff.ts): the
   * playlist and the detail view pass the very same <video> between them, and
   * for that element `loadedmetadata` has long fired and will not fire again.
   * Whatever it is doing continues untouched — playing stays playing, paused
   * stays paused, and the position is wherever it is, so `startAt` (the second
   * the other route reported, floored) is not applied on top of it. Only an
   * element VideoElement reports as adopted qualifies: a fresh one can reach
   * HAVE_METADATA before this runs and must still take the normal path, or
   * its `startAt` would be lost.
   */
  // The element and source whose adoption side effects (the start and end
  // callbacks) have already run. StrictMode runs the effect below twice on
  // mount; reporting the end twice would move the playlist on two items.
  const adoptedOnceRef = useRef<{ el: HTMLVideoElement; src: string } | null>(
    null,
  );
  const adoptLoadedElement = () => {
    const v = ref.current;
    const attached = attachedRef.current;
    if (!v || attached?.el !== v || !attached.adopted) return;
    if (!isSameSource(v, src)) return;
    // The same file playing on: at the speed it was playing at.
    setSpeed(
      PLAYBACK_SPEEDS.includes(v.playbackRate) ? v.playbackRate : NORMAL_SPEED,
    );
    const firstTime =
      adoptedOnceRef.current?.el !== v || adoptedOnceRef.current.src !== src;
    adoptedOnceRef.current = { el: v, src };
    // What the element did while nobody was listening: the events that would
    // have told this host are gone, so read the state instead. A failure comes
    // first — one during the parked window commonly leaves no metadata behind.
    if (isFatalMediaError(v.error)) {
      handleElementError(v);
      return;
    }
    if (v.readyState < HAVE_METADATA) return;
    haveMetadataRef.current = true;
    appliedStartRef.current = true;
    // A stream the other route re-served from `?t=` reports positions
    // relative to that second (see `offset`).
    const streamOffset = streamOffsetOf(v.getAttribute("src"));
    setAudioTrack(previewAudioTrackOf(v.getAttribute("src")));
    pendingAudio.current = null;
    setOffset(streamOffset);
    reportPosition(streamOffset + v.currentTime);
    setLoaded(true);
    if (isFinite(v.duration)) {
      setNativeDur(v.duration);
      onNativeDuration(v.duration);
    }
    if (v.ended) {
      setPlaying(false);
      if (firstTime) onEnded?.();
      return;
    }
    setPlaying(!v.paused);
    if (!v.paused) {
      // Playing on from the previous host: where it stops is this host's to
      // report now (the previous one reported where it handed over).
      playbackPosition.markPlayed();
    }
    if (!v.paused && firstTime) {
      // The `play` that started it went to the previous host, which recorded
      // the play; this host still owes its own callers the start.
      onPlaybackStart?.();
      playedRef.current = true;
      if (recordPlay) onPlayed();
    }
  };

  // Layout effect, not passive: an adopted element is already on screen, and
  // deciding `loaded` after the browser has painted would show it transparent
  // for a frame and then fade it in.
  useLayoutEffect(() => {
    // Resetting playback state when the file (id/src) changes is a legitimate prop-change initialization, so synchronous setState is allowed here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    resetPlaybackState();
    playedRef.current = false;
    setSpeed(NORMAL_SPEED);
    adoptLoadedElement();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, src, subtitleKey]);

  useEffect(
    () => () => {
      stopTimer();
      if (retryTimerRef.current != null) clearTimeout(retryTimerRef.current);
      cancelQueuedSeek();
    },
    [],
  );

  // Seek operation. Use currentTime if the target falls within a seekable range,
  // otherwise re-stream via ?t. Remuxed containers (mkv/avi/wmv/flv/ts) are piped
  // without Range support, so seekable only covers the buffered portion — checking
  // length > 0 isn't enough; the target time must actually be inside one of the ranges.
  /**
   * @param fromRun whether this is the run of key presses landing its target.
   *   Anything else — the seek bar, a scene click, the resumed position — is a
   *   seek asked for outright, and supersedes the run: leaving its target in
   *   place would have `onSeeked` chase it and undo the seek just made.
   */
  const seek = (t: number, fromRun = false) => {
    const v = ref.current;
    if (!v) return;
    if (fromRun) {
      if (seekTimerRef.current != null) {
        clearTimeout(seekTimerRef.current);
        seekTimerRef.current = null;
      }
    } else {
      cancelQueuedSeek();
    }
    // Nothing loaded yet — an item that has only just been swapped in. Whether
    // this source can be seeked at all is not knowable until its metadata
    // arrives, and guessing "stream" here re-serves the file with a `?t=` that
    // the server ignores for everything but a remuxed container: playback would
    // silently restart from the top while `offset` told the UI otherwise.
    if (!haveMetadataRef.current) {
      deferredSeekRef.current = t;
      return;
    }
    // Playback has been placed; a start position arriving late (see the
    // effect below `seekRef`) must not move it again.
    appliedStartRef.current = true;
    const source = v.getAttribute("src") ?? src;
    const relative = t - streamOffsetOf(source);
    let inSeekable = false;
    for (let i = 0; i < v.seekable.length; i++) {
      if (relative >= v.seekable.start(i) && relative <= v.seekable.end(i)) {
        inSeekable = true;
        break;
      }
    }
    if (isFinite(v.duration) && inSeekable) {
      v.currentTime = relative;
    } else {
      // Loading a remuxed stream must carry over play/pause. A seek asked for
      // before the metadata loaded reaches here with the element still paused:
      // it has not played yet (`played` is empty) and autoplay is about to
      // start it. That is not the same as one that was paused, which
      // `onPause` tells apart by withdrawing autoplay.
      const resume = !v.paused || (v.autoplay && v.played.length === 0);
      v.autoplay = resume;
      lastStreamSeekRef.current = Date.now();
      setOffset(t);
      reportPosition(t);
      v.src = withStreamSeek(source, t);
      v.load();
      if (resume) void v.play().catch(() => {});
    }
  };

  // Expose seek so the parent (scene click) can call it. Via ref for closure freshness.
  const seekRef = useRef(seek);
  // Sync the latest seek into a ref (written after commit, not during render). Syncing every commit is equivalent to before.
  useEffect(() => {
    seekRef.current = seek;
  });

  // A start position that arrives after the metadata did. The playlist mounts
  // the player straight from the queue and learns an item's resume point only
  // once its details come back, which can be after the element has loaded;
  // the start is still owed, once, unless something already placed playback
  // (an adopted element, or the initial seek itself).
  useEffect(() => {
    if (startAt > 0 && haveMetadataRef.current && !appliedStartRef.current) {
      appliedStartRef.current = true;
      seekRef.current(startAt);
    }
  }, [startAt]);
  // Stable, so the imperative handle below can just close over it.
  const togglePlay = useCallback(() => {
    const v = ref.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => {});
    else v.pause();
  }, []);

  useImperativeHandle(
    handleRef,
    () => ({
      seek: (t) => seekRef.current(t),
      play: () => {
        void ref.current?.play().catch(() => {});
      },
      pause: () => {
        ref.current?.pause();
      },
      togglePlay,
      // Through the ref, not the closure: this handle is rebuilt only when
      // togglePlay changes, so a captured position would go stale immediately.
      currentTime: () => (haveMetadataRef.current ? posRef.current : null),
      ended: () => ref.current?.ended ?? false,
      playbackRate: () => speedRef.current,
    }),
    [togglePlay],
  );

  // Mirror the play/pause state out so an external control bar can render it.
  // Read through a ref (the convention in this file) so a caller passing an
  // inline closure does not make this fire on each of its own renders — the
  // playlist player wakes its control bar from here, and that turned into a bar
  // that could never stay hidden.
  const onPlayingChangeRef = useRef(onPlayingChange);
  useEffect(() => {
    onPlayingChangeRef.current = onPlayingChange;
  });
  useEffect(() => {
    onPlayingChangeRef.current?.(playing);
  }, [playing]);

  /** Whether the element can reach `t` on its own, without re-serving. */
  const canSeekNatively = (v: HTMLVideoElement, t: number) => {
    if (!haveMetadataRef.current || !isFinite(v.duration)) return false;
    const relative = t - streamOffsetOf(v.getAttribute("src"));
    for (let i = 0; i < v.seekable.length; i++) {
      if (relative >= v.seekable.start(i) && relative <= v.seekable.end(i))
        return true;
    }
    return false;
  };

  /** Hand the second the run has reached to the element. */
  const flushSeek = () => {
    if (seekTimerRef.current != null) {
      clearTimeout(seekTimerRef.current);
      seekTimerRef.current = null;
    }
    const target = seekTargetRef.current;
    if (target == null) return;
    setScrub(null);
    seekRef.current(target, true);
  };

  /**
   * Aim at a second. A file the element can seek by itself is moved at once —
   * that is what makes holding the key feel like fast-forwarding — while a
   * stream, where every seek costs an ffmpeg and a reload, is moved at most
   * every {@link STREAM_SEEK_INTERVAL_MS} with the final target always landing.
   *
   * The target survives the press (see {@link SEEK_RUN_IDLE_MS}) so the next one
   * measures from it rather than from a position report that has not caught up.
   */
  const queueSeek = (t: number) => {
    const v = ref.current;
    if (!v) return;
    seekTargetRef.current = t;
    if (runIdleTimerRef.current != null) clearTimeout(runIdleTimerRef.current);
    runIdleTimerRef.current = setTimeout(() => {
      runIdleTimerRef.current = null;
      seekTargetRef.current = null;
    }, SEEK_RUN_IDLE_MS);

    if (canSeekNatively(v, t)) {
      // One at a time. Assigning `currentTime` again while the element is still
      // seeking replaces the request it was working on, and a key repeating
      // every ~33ms replaces it forever: the position runs ahead while no frame
      // is ever decoded, so the picture sits frozen on the second the run
      // started from. The `seeked` handler picks the newest target up the
      // moment the current one lands.
      if (!v.seeking) flushSeek();
      return;
    }
    // Show where the run is heading while the stream catches up.
    setScrub(t);
    const since = Date.now() - lastStreamSeekRef.current;
    if (since >= STREAM_SEEK_INTERVAL_MS) {
      flushSeek();
      return;
    }
    if (seekTimerRef.current != null) clearTimeout(seekTimerRef.current);
    seekTimerRef.current = setTimeout(
      flushSeek,
      STREAM_SEEK_INTERVAL_MS - since,
    );
  };

  // Relative skip (±seconds). Clamped to the total duration, measured from where
  // the run of presses has got to rather than from the last reported position.
  const skip = (delta: number) => {
    const base = seekTargetRef.current ?? posRef.current;
    const max = totalRef.current;
    let t = base + delta;
    if (t < 0) t = 0;
    if (max && t > max) t = max;
    queueSeek(t);
  };

  const toggleFullscreen = () => {
    const el = fullscreenTargetRef?.current ?? wrapRef.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen().catch(() => {});
  };

  const zoomFitRef = useRef(zoom.fit);
  useEffect(() => {
    zoomFitRef.current = zoom.fit;
  });

  // Track fullscreen state so the video can fill the screen (the default max-h cap would otherwise leave black bars).
  // The fullscreen element may be an ancestor (fullscreenTargetRef), so containment is the check.
  useEffect(() => {
    const onFsChange = () => {
      const fs = document.fullscreenElement;
      setIsFullscreen(
        fs != null && wrapRef.current != null && fs.contains(wrapRef.current),
      );
      // The stage changes size by far, so the view starts again at fit.
      zoomFitRef.current();
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  // Keep paging chords fresh for the keydown closure (registered once).
  const navKeysRef = useRef(navKeys);
  // Sync the latest navKeys into a ref (written after commit, not during render). Syncing every commit is equivalent to before.
  useEffect(() => {
    navKeysRef.current = navKeys;
  });

  // Keyboard shortcuts. Disabled while a tag input or similar is focused, or
  // when the host owns the keys (`shortcuts`).
  useEffect(() => {
    if (!shortcuts) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTyping() || isLayerOnTop(wrapRef.current)) return;
      // Ignore modified combos (browser / Emacs-style shortcuts).
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Yield keys claimed by file paging (e.g. Vim's "l") so they don't also seek.
      const nk = navKeysRef.current;
      if (nk && (matchAny(e, nk.prev) || matchAny(e, nk.next))) return;
      switch (e.code) {
        case "Space":
        case "KeyK":
          e.preventDefault();
          togglePlay();
          break;
        case "ArrowRight":
          e.preventDefault();
          skip(5);
          break;
        case "ArrowLeft":
          e.preventDefault();
          skip(-5);
          break;
        case "KeyL":
          e.preventDefault();
          skip(10);
          break;
        case "KeyJ":
          e.preventDefault();
          skip(-10);
          break;
        case "KeyF":
          // Chromeless means the caller owns the frame, its fullscreen control
          // and therefore this key too; acting here as well would cancel it out.
          if (!chromeless) toggleFullscreen();
          break;
        case "KeyM":
          toggleMuted();
          break;
        case "ArrowUp":
          e.preventDefault();
          bumpVolume(VOLUME_STEP);
          break;
        case "ArrowDown":
          e.preventDefault();
          bumpVolume(-VOLUME_STEP);
          break;
        case "Home":
        case "Digit0":
          e.preventDefault();
          seekRef.current(0);
          break;
      }
      const speedStep = speedKeyStep(e);
      if (speedStep) {
        e.preventDefault();
        setSpeed((s) => stepSpeed(s, speedStep));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // All handlers go through refs / stable references, so registering once is
    // enough; `chromeless` (read by the handler) and `shortcuts` (whether to
    // listen at all) are props, so it re-binds on the rare occasion either
    // changes.
  }, [togglePlay, chromeless, shortcuts]);

  // Event coordinates on the seek bar → {ratio, t}.
  // ratio is computed from getBoundingClientRect+clientX (consistent even under CSS zoom). Positioning
  // is done with % rather than px to avoid double-scaling from zoom.
  const posFromEvent = (
    e: React.PointerEvent,
  ): { ratio: number; t: number } | null => {
    const el = trackRef.current;
    if (!el || !total) return null;
    const r = el.getBoundingClientRect();
    const ratio = r.width
      ? Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
      : 0;
    return { ratio, t: ratio * total };
  };

  const onTrackMove = (e: React.PointerEvent) => {
    const p = posFromEvent(e);
    if (!p) return;
    setHover(p);
    desiredRef.current = quantize(p.t);
    startTimer();
    if (draggingRef.current) setScrub(p.t);
  };

  const onTrackDown = (e: React.PointerEvent) => {
    const p = posFromEvent(e);
    if (!p) return;
    draggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setScrub(p.t);
    setHover(p);
    desiredRef.current = quantize(p.t);
    startTimer();
  };

  const onTrackUp = (e: React.PointerEvent) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    const p = posFromEvent(e);
    if (p) seek(p.t);
    setScrub(null);
  };

  const onTrackLeave = () => {
    if (draggingRef.current) return;
    setHover(null);
    stopTimer();
  };

  // A caller that handles failures itself (the playlist player skips the item)
  // gets the message through onFatalError instead of the built-in panel. The
  // effect sits above the early return so the hook order stays unconditional.
  useEffect(() => {
    if (error && onFatalError) onFatalError(error);
  }, [error, onFatalError]);

  // A remuxed file is a stream, so the server can start it at `startAt` for
  // the same one ffmpeg run that starting at the top would cost. The element
  // keeps whatever `?t=` it was loaded with when `startAt` changes later:
  // VideoElement sees the same file and leaves it alone. An empty `src` (the
  // media origin not known yet) has no URL to add it to.
  const openedAtStart =
    remuxed && startAt > 0 && src ? withStreamSeek(src, startAt) : null;

  if (error && onFatalError) return null;

  if (error) {
    return (
      <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-card bg-surface p-8 text-center text-muted">
        <p>{t("player.playFailed")}</p>
        {/* Selectable: the raw codec / MediaError string belongs in bug reports. */}
        <p className="select-text text-xs">{error}</p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              // Remount the <video> (the error return unmounts it) with fully
              // reset per-file state and let autoplay kick in again.
              resetPlaybackState();
            }}
          >
            <RotateCcw />
            {t("player.reload")}
          </Button>
          {/* Another PC's file has no local path to hand to the OS. */}
          {!isRemoteId(wsId) && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => shell.openExternal(id, wsId)}
            >
              <ExternalLink />
              {t("player.openExternal")}
            </Button>
          )}
        </div>
      </div>
    );
  }

  const pct = total ? `${Math.min(100, (displayPos / total) * 100)}%` : "0%";
  const controlsVisible = !chromeless && loaded && (!playing || hover != null);
  // The audio and subtitles panel has a column per kind of track with
  // something to choose between.
  const hasAudioChoice = (audioTracks?.length ?? 0) > 1;
  const hasSubtitleChoice =
    showSubtitles &&
    !!subtitleTracks?.some((track) => isTextSubtitle(track.codec));
  const aspectRatio =
    width && height && width > 0 && height > 0
      ? `${width} / ${height}`
      : "16 / 9";

  // Bookmark toggle. If a bookmark exists within BOOKMARK_NEAR_EPS of the current display
  // position, the button removes it; otherwise it adds one at the current position.
  const showBookmarkButton = !!onAddBookmark && !!onRemoveBookmark;
  const nearBookmark = findNearestBookmark(bookmarks ?? [], displayPos);
  const onBookmarkToggle = () => {
    if (nearBookmark) onRemoveBookmark?.(nearBookmark.id);
    else onAddBookmark?.(Math.max(0, displayPos));
  };

  // Freeze playback before opening the save dialog: the exported position is
  // captured here, but letting the video run on behind the dialog would drift
  // away from the frame the user chose.
  const onExportClick = () => {
    ref.current?.pause();
    onExportFrame?.(Math.max(0, displayPos));
  };

  // The detail view boxes the video to its aspect ratio and caps it at 78vh so
  // the metadata below it stays on screen. Neither applies when the video is the
  // whole screen: the playlist player hands it the entire stage, and letterboxing
  // is the blurred backdrop's job, not a gap in the layout.
  const fillsParent = chromeless || isFullscreen;

  return (
    <div
      ref={wrapRef}
      className={`group relative flex w-full items-center justify-center overflow-hidden ${
        // Opaque on its own, but not in the playlist player: the stage there
        // already paints a blurred cover of this very file behind it, and black
        // here would hide it and turn the letterbox bars into flat gaps.
        chromeless ? "bg-transparent" : "bg-black"
      } ${
        fillsParent
          ? `${chromeless ? "h-full" : "h-screen"} rounded-none`
          : "max-h-[78vh] rounded-card"
      }`}
      style={fillsParent ? undefined : { aspectRatio }}
    >
      {/* Skipped in the playlist player: the stage's blurred cover of this very
          file is already the placeholder, and a grey sheet over it would flash
          on every item change. */}
      {!loaded && !chromeless && (
        <Skeleton
          className="absolute inset-0 z-10 rounded-none bg-overlay"
          aria-hidden="true"
        />
      )}
      {/* Holds the video so the zoom's transform stays here when the element
          is handed to the playlist player. */}
      <div
        data-slot="video-picture"
        className={`absolute inset-0 flex items-center justify-center ${
          zoom.zoomed
            ? `touch-none select-none ${zoom.dragging ? "cursor-grabbing" : "cursor-grab"}`
            : ""
        }`}
        style={zoom.pictureStyle}
        {...zoom.panHandlers}
      >
        <VideoElement
          videoRef={ref}
          onAttach={onAttach}
          src={openedAtStart ?? src}
          autoPlay={autoplay}
          className={`h-full w-full object-contain transition-opacity ${
            chromeless
              ? "max-h-full"
              : isFullscreen
                ? "max-h-screen"
                : "max-h-[78vh]"
          } ${loaded ? "opacity-100" : "opacity-0"}`}
          onClick={() => {
            if (!zoom.panned()) togglePlay();
          }}
          onPlay={() => {
            setPlaying(true);
            onPlaybackStart?.();
            if (recordPlay) {
              void api.fileRecordPlay(id, wsId, "browser", position);
            }
            playbackPosition.markPlayed();
            if (recordPlay && !playedRef.current) {
              playedRef.current = true;
              onPlayed();
            }
          }}
          onPause={() => {
            setPlaying(false);
            // A pause, whoever asked for it, withdraws autoplay: a stream paused
            // while still loading has not played either, and `seek` must not
            // take it for one that is about to start.
            if (ref.current) ref.current.autoplay = false;
            const v = ref.current;
            const sample = v && sampleOf(v);
            if (sample) playbackPosition.flush(sample);
          }}
          onEnded={() => {
            setPlaying(false);
            const v = ref.current;
            const sample = v && sampleOf(v);
            if (sample) playbackPosition.flush(endedSample(sample));
            onEnded?.();
          }}
          onVolumeChange={() => {
            const v = ref.current;
            if (v) syncFromElement(v.volume, v.muted);
          }}
          onLoadedMetadata={() => {
            const v = ref.current;
            if (!v) return;
            // Before anything else: seeks made from here on can be decided on
            // their merits rather than deferred.
            haveMetadataRef.current = true;
            pendingAudio.current = null;
            // The stream works again, so a later interruption may retry too.
            netRetriedRef.current = false;

            setLoaded(true);
            // Apply the shared volume/mute to this freshly-loaded element. The
            // effect above only fires when the value changes, so this is what
            // covers an element that is new rather than a value that is new.
            v.volume = volume;
            v.muted = muted;
            v.playbackRate = speedRef.current;
            if (isFinite(v.duration)) {
              setNativeDur(v.duration);
              onNativeDuration(v.duration);
            }
            // Read the offset off the element: it may have been loaded from a
            // `?t=` before this host saw it (opened at `startAt`, or handed
            // over before its metadata arrived).
            const source = v.getAttribute("src");
            const streamOffset = streamOffsetOf(source);
            setOffset(streamOffset);
            reportPosition(streamOffset + v.currentTime);
            // Apply the initial seek (a resume point, a scene, a bookmark) once,
            // unless the file was loaded from there already (`openedAtStart`).
            if (startAt > 0 && !appliedStartRef.current) {
              appliedStartRef.current = true;
              if (source !== openedAtStart) seekRef.current(startAt);
            }
            // A seek asked for while there was nothing loaded yet. It comes after
            // the initial seek because it is the newer intent of the two.
            const deferred = deferredSeekRef.current;
            if (deferred != null) {
              deferredSeekRef.current = null;
              seekRef.current(deferred);
            }
            // A stream reopened at another second lands here, not in onSeeked.
            setTimingTick((n) => n + 1);
          }}
          onLoadedData={() => {
            const v = ref.current;
            // A codec this Chromium has no decoder for, such as HEVC on Linux,
            // loads and plays its sound with a black picture and no error. The
            // scan measured a picture (width), so switch to the preview where
            // that can help, or report it as undecodable. The playlist may not
            // know the width yet; a codec that can switch has a picture.
            if (
              v &&
              v.videoWidth === 0 &&
              (fallbackToPreview || (width != null && width > 0))
            ) {
              if (switchToPreview(v)) return;
              log.error("video loaded without a picture", { src });
              setError(t("player.errNoPicture"));
            }
          }}
          onTimeUpdate={() => {
            const v = ref.current;
            if (!v) return;
            reportPosition(offset + v.currentTime);
            const sample = v.paused ? null : sampleOf(v);
            if (sample) playbackPosition.tick(sample);
          }}
          onSeeked={() => {
            const v = ref.current;
            // A seek is a new place to come back to, playing or paused (a
            // paused seek has no `timeupdate` stream to carry it otherwise).
            const sample = v && sampleOf(v);
            if (sample)
              playbackPosition.tick(sample, POSITION_SEEK_INTERVAL_MS);
            if (v) {
              reportPosition(
                streamOffsetOf(v.getAttribute("src")) + v.currentTime,
              );
              setTimingTick((n) => n + 1);
            }
            const target = seekTargetRef.current;
            if (!v || target == null) return;
            // The run moved on while this seek was in flight; go where it points
            // now. Landing on the target ends the chain.
            const reached =
              streamOffsetOf(v.getAttribute("src")) + v.currentTime;
            if (Math.abs(reached - target) > SEEK_SETTLED_SEC) flushSeek();
          }}
          onError={() => {
            const v = ref.current;
            if (v) handleElementError(v);
          }}
        />
      </div>

      {videoAdjustments && (
        <VideoGradeOverlay
          key={`${wsId}:${id}`}
          videoRef={ref}
          playing={playing}
          loaded={loaded}
          panel={videoAdjustments}
          pictureStyle={zoom.pictureStyle}
          pictureScale={zoom.pictureScale}
          t={t}
        />
      )}

      {trackUnavailable && (
        <div
          role="status"
          className="pointer-events-none absolute inset-x-0 top-3 mx-auto w-fit rounded-item bg-black/80 px-2 py-1 text-xs text-white"
        >
          {t("player.audioTrackUnavailable")}
        </div>
      )}
      {/* Center play/pause indicator (shown large while paused). */}
      {!chromeless && loaded && !playing && (
        <button
          type="button"
          onClick={togglePlay}
          // Zoomed in, only the round button takes the press: the rest of the
          // picture is there to be dragged.
          className={`absolute inset-0 flex items-center justify-center ${
            zoom.zoomed ? "pointer-events-none" : ""
          }`}
          title={t("player.play")}
        >
          <span className="pointer-events-auto flex h-16 w-16 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition group-hover:bg-black/70">
            <Play size={30} className="translate-x-0.5" />
          </span>
        </button>
      )}

      {/* After the round play button, so the captions can still be dragged
          while paused. They stay above the control bar while it shows (the
          same conditions as the bar's own); a dragged position may go lower
          when it hides. Kept while dragged, even when the cue ends. */}
      {(caption || captionDrag.dragging) && (
        <div
          ref={captionAreaRef}
          data-slot="video-subtitles"
          className={`pointer-events-none absolute inset-x-5 top-3 ${
            !captionDrag.position || controlsVisible || captionDrag.dragging
              ? "bottom-20"
              : "bottom-3 group-hover:bottom-20 group-has-[[aria-expanded=true]]:bottom-20"
          }`}
        >
          <div
            className={`pointer-events-auto absolute w-max max-w-full touch-none select-none whitespace-pre-line rounded-item bg-black/80 px-3 py-1 text-center text-white ${
              captionDrag.dragging ? "cursor-grabbing" : "cursor-move"
            } ${isFullscreen ? "text-lg md:text-2xl" : "text-sm md:text-lg"}`}
            style={captionDrag.style}
            onClick={() => {
              if (!captionDrag.dragged()) togglePlay();
            }}
            {...captionDrag.handlers}
          >
            {caption}
          </div>
        </div>
      )}

      {/*
        Custom controls (with a frame preview at the hover position).
        Not rendered at all when chromeless: leaving it in the tree at
        opacity 0 would keep its buttons clickable and tab-reachable.
        It stays shown while a popover from it is open (`aria-expanded`):
        the panel renders elsewhere, so hovering it leaves the bar.
      */}
      {!chromeless && (
        <div
          className={`absolute inset-x-0 bottom-0 flex flex-col gap-1 bg-linear-to-t from-black/85 via-black/40 to-transparent px-3 pb-2 pt-8 text-white transition-opacity has-[[aria-expanded=true]]:opacity-100 ${
            controlsVisible ? "opacity-100" : "opacity-0"
          } group-hover:opacity-100`}
        >
          {/* Seek bar + preview. */}
          {/*
            The track doubles as the "measurement" surface and the positioning reference (offsetParent) for the thumb/preview.
            To widen the hit area, the track is made tall, while the visual bar is drawn thin in the center.
          */}
          <div
            ref={trackRef}
            onPointerDown={onTrackDown}
            onPointerMove={onTrackMove}
            onPointerUp={onTrackUp}
            onPointerLeave={onTrackLeave}
            className="group/bar relative flex h-5 w-full cursor-pointer items-center"
            title={total ? t("player.seek") : undefined}
          >
            {/* Visual bar + playback-position fill (thicker on hover) */}
            <div className="pointer-events-none h-1 w-full overflow-hidden rounded-full bg-white/25 transition-[height] group-hover/bar:h-1.5">
              <div
                className="h-full rounded-full bg-[var(--c-primary)]"
                style={{ width: pct }}
              />
            </div>
            {/* Thumb (relative to the track, % positioning is zoom-invariant) */}
            <div
              className={`pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow transition-opacity ${
                hover || scrub != null ? "opacity-100" : "opacity-0"
              }`}
              style={{ left: hover ? `${hover.ratio * 100}%` : pct }}
            />
            {/* Frame preview at the hover position (relative to the track, shown above) */}
            {hover && total && (
              <div
                className="pointer-events-none absolute bottom-full z-10 mb-3 flex -translate-x-1/2 flex-col items-center"
                // Clamp the preview overflow using the track's actual width. The DOM measurement
                // must be read during render, and turning it into state would shift the measurement
                // timing and change behavior, so the rule is suppressed here.
                style={{
                  // eslint-disable-next-line react-hooks/refs
                  left: `${clampPreview(hover.ratio, trackRef.current?.clientWidth ?? 0) * 100}%`,
                }}
              >
                <img
                  src={`${mediaBase}/ws/${wsId}/frame/${id}?t=${previewT ?? quantize(hover.t)}`}
                  alt=""
                  // max-w-none: cancels Tailwind preflight's img{max-width:100%}.
                  // Prevents the image from being squashed horizontally when the containing block's available width shrinks at later positions.
                  className="h-28 w-auto max-w-none rounded-control border border-white/30 bg-black shadow-lg"
                />
                <span className="mt-1 rounded-item bg-black/75 px-1.5 py-0.5 text-2xs tabular-nums">
                  {fmtTime(hover.t)}
                </span>
              </div>
            )}
          </div>

          {/* Controls row. */}
          <div className="flex items-center gap-1 text-xs">
            <CtrlButton onClick={() => skip(-10)} title={t("player.back10")}>
              <SkipBack size={18} />
            </CtrlButton>
            <CtrlButton
              onClick={togglePlay}
              title={playing ? t("player.pauseKey") : t("player.playKey")}
            >
              {playing ? <Pause size={20} /> : <Play size={20} />}
            </CtrlButton>
            <CtrlButton onClick={() => skip(10)} title={t("player.forward10")}>
              <SkipForward size={18} />
            </CtrlButton>
            {showBookmarkButton && (
              <CtrlButton
                onClick={onBookmarkToggle}
                disabled={bookmarkPending}
                title={
                  nearBookmark
                    ? t("player.bookmarkRemove", {
                        time: fmtTime(nearBookmark.sec),
                      })
                    : t("player.bookmarkAdd")
                }
              >
                {nearBookmark ? (
                  <BookmarkCheck
                    size={18}
                    className="fill-current text-[var(--c-primary)]"
                  />
                ) : (
                  <Bookmark size={18} />
                )}
              </CtrlButton>
            )}
            {onExportFrame && (
              <CtrlButton
                onClick={onExportClick}
                disabled={exportPending}
                title={t("player.exportFrame")}
              >
                <Camera size={18} />
              </CtrlButton>
            )}
            <span className="ml-1 tabular-nums">{fmtTime(displayPos)}</span>
            <span className="opacity-50">/</span>
            <span className="tabular-nums opacity-80">
              {total ? fmtTime(total) : "--:--"}
            </span>
            <div className="ml-auto flex items-center gap-1">
              {(hasAudioChoice || hasSubtitleChoice) && (
                <TrackPanel
                  audio={
                    hasAudioChoice && audioTracks
                      ? {
                          tracks: audioTracks,
                          value: audioTrack,
                          disabled: !loaded,
                          onChange: chooseAudioTrack,
                        }
                      : undefined
                  }
                  subtitles={
                    hasSubtitleChoice && subtitleTracks
                      ? {
                          tracks: subtitleTracks,
                          value: subtitle,
                          onChange: (choice) => {
                            setSubtitle(choice);
                            saveSubtitlePreference(subtitleKey, choice);
                          },
                          audioLanguage,
                          autoTrack: autoSubtitle,
                          shown: subtitlesOn,
                          status: subtitleStatus,
                          moved: captionDrag.position != null,
                          onResetPosition: captionDrag.reset,
                        }
                      : undefined
                  }
                  portalTarget={() =>
                    fullscreenTargetRef?.current ?? wrapRef.current
                  }
                  t={t}
                />
              )}
              <SpeedMenu
                speed={speed}
                onChange={setSpeed}
                className={CTRL_BUTTON_CLASS}
                look="dark"
                portalTarget={() =>
                  fullscreenTargetRef?.current ?? wrapRef.current
                }
              />
              <div className="group/vol flex items-center">
                <CtrlButton
                  onClick={toggleMuted}
                  title={muted ? t("player.unmute") : t("player.mute")}
                >
                  {muted || volume === 0 ? (
                    <VolumeX size={18} />
                  ) : (
                    <Volume2 size={18} />
                  )}
                </CtrlButton>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={VOLUME_STEP}
                  value={muted ? 0 : volume}
                  onChange={(e) => setVolume(Number(e.target.value))}
                  className="w-0 accent-[var(--c-primary)] opacity-0 transition-all group-hover/vol:ml-1 group-hover/vol:w-20 group-hover/vol:opacity-100"
                  title={t("player.volume")}
                />
              </div>
              {zoom.ready && (
                <div className="flex items-center">
                  <CtrlButton
                    onClick={zoom.zoomOut}
                    disabled={!zoom.zoomed}
                    title={t("media.zoomOut")}
                  >
                    <ZoomOut size={18} />
                  </CtrlButton>
                  <span className="min-w-10 text-center tabular-nums">
                    {zoom.percent}%
                  </span>
                  <CtrlButton
                    onClick={zoom.zoomIn}
                    disabled={!zoom.canZoomIn}
                    title={t("media.zoomIn")}
                  >
                    <ZoomIn size={18} />
                  </CtrlButton>
                  <CtrlButton
                    onClick={zoom.fit}
                    disabled={!zoom.zoomed}
                    title={t("media.zoomFit")}
                  >
                    <Shrink size={18} />
                  </CtrlButton>
                </div>
              )}
              <CtrlButton
                onClick={toggleFullscreen}
                title={t("player.fullscreen")}
              >
                <Maximize size={18} />
              </CtrlButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

function CtrlButton({
  onClick,
  title,
  disabled,
  children,
}: {
  onClick: () => void;
  title: string;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      disabled={disabled}
      className={CTRL_BUTTON_CLASS}
    >
      {children}
    </button>
  );
}

// Round the ratio with about 80px (layout) of margin so the preview doesn't overflow the bar edges too much.
function clampPreview(ratio: number, width: number): number {
  if (!width) return ratio;
  const margin = Math.min(0.45, 80 / width);
  return Math.min(1 - margin, Math.max(margin, ratio));
}

// File detail + player. /file/:id. Plays via local HTTP serving, offers external-player launch,
// tag editing, rating, and metadata display. Single-column YouTube-like layout: a large
// player on top, title/controls right below, then meta, tags, scenes, and history stacked as cards.
//
// This file composes the route. The pieces live beside it: where closing lands
// (useCloseTarget), modal / side peek / full screen (useDetailPresentation),
// every write to the file (useDetailMutations) except the note, which NoteCard
// saves as the user types (useNoteWriter), audio in the bottom bar
// (useAudioDetail), prev/next (usePrevNextNavigation), and the title row,
// rating/tags card and play history as components.
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { applyTagFilter, showFolderInLibrary } from "@/lib/ui-events";
import { fileNameOf, folderPathOf } from "@/lib/relPath";
import { subtitlePreferenceKey } from "@/lib/subtitlePreference";
import { readEmbeddedTracks } from "@shared/embeddedSubtitles";
import { isNormalizedFolderPath } from "@shared/folderPath";
import { api } from "@/ipc/client";
import { fileWorkspaceId } from "./fileWorkspace";
import { useAppStatus } from "@/hooks/useAppStatus";
import { useReadOnly } from "@/hooks/useReadOnly";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { useWatchLater } from "@/hooks/useWatchLater";
import { useWatchLaterHotkey } from "@/hooks/useWatchLaterHotkey";
import { useRecordImageView } from "@/hooks/useRecordImageView";
import { useSpectrumPatternHotkey } from "@/audio/useSpectrumPatternHotkey";
import { useI18n } from "@/i18n/I18nProvider";
import { formatChords } from "@/settings/keybindings";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { useResumeStart } from "@/hooks/useResumeStart";
import { useMediaSession } from "@/hooks/useMediaSession";
import { usePreferences } from "@/settings/PreferencesProvider";
import { ResumeNotice } from "@/components/ResumeNotice";
import { MediaModal, TopBar } from "./MediaModal";
import { ZoomableImage } from "./ZoomableImage";
import { asksToPlay } from "@/lib/fileHref";
import { VideoPlayer, type PlayerHandle } from "./VideoPlayer";
import { hasHdrTransfer } from "@/video/colorGrade";
import {
  needsVideoPreview,
  isRemuxedVideo,
  switchesToPreview,
} from "@shared/playbackTracks";
import { useAudioActions } from "@/audio/useAudioPlayer";
import { hasThumbFile, thumbUrl } from "@/lib/thumbUrl";
import { mediaSrcOf } from "@/lib/mediaSrc";
import { AudioCompact, AudioStage } from "./AudioStage";
import { DetailActions } from "./DetailActions";
import { PlayHistory } from "./PlayHistory";
import { RatingTagsCard } from "./RatingTagsCard";
import { useAudioDetail } from "./useAudioDetail";
import { useCloseTarget } from "./useCloseTarget";
import { useDetailMutations } from "./useDetailMutations";
import { useDetailPresentation } from "./useDetailPresentation";
import { useThumbVersion } from "./useThumbVersion";
import { Scenes } from "./Scenes";
import { sceneIndexAtPosition } from "./scenePosition";
import { SceneBookmarks } from "./SceneBookmarks";
import { DownloadOriginCard } from "./DownloadOriginCard";
import { MetaChips } from "./MetaChips";
import { PhotoDetailsCard } from "./PhotoDetailsCard";
import { usePrevNextNavigation } from "./usePrevNextNavigation";
import {
  dropFromWatchLaterCache,
  invalidateCollectionSearches,
  invalidatePlayedSearches,
} from "@/lib/queryCache";

const IMAGE_BG_INVERTED_KEY = "meguri.image.backgroundInverted";

// The note editor (Tiptap) is only fetched once a detail is open.
const NoteCard = lazy(() => import("./NoteCard"));

export default function MediaDetail() {
  const { t, lang } = useI18n();
  const { sceneCount } = usePreferences();
  const titleId = useId();
  const { id } = useParams();
  const fileId = Number(id);
  // Optional initial seek position (seconds), e.g. when the playlist hands over.
  const [searchParams] = useSearchParams();
  // Each navigation's key: the same `?t=` asked for again is a new request.
  const location = useLocation();
  // Null when absent: `?t=0` is a start asked for, not a missing one.
  const tParam = searchParams.get("t");
  const explicitStartAt =
    tParam != null && Number.isFinite(Number(tParam)) ? Number(tParam) : null;
  // Arrived from the playlist player: it hands over where it was with `?t=`,
  // or leaves `t` off when that was near the top — either way it, not the
  // stored resume point (which may predate a "start over" there), decides.
  const fromPlayer = searchParams.get("from") === "player";
  // `?autoplay=0` opts out of automatic playback (e.g. when entering from a
  // file-name click). Any other value (including omission) keeps the default
  // auto-play behavior.
  const autoplay = searchParams.get("autoplay") !== "0";
  const qc = useQueryClient();
  const navigate = useNavigate();
  const {
    pause: pauseAudio,
    seek: seekAudio,
    isCurrent: isCurrentAudio,
  } = useAudioActions();
  // Filtering the library by a tag only makes sense with the library visible, so
  // this closes the detail — to `/` rather than back to Discovery, since Discovery
  // has no notion of the list's filter.
  const onTagFilter = useCallback(
    (qualifiedName: string) => {
      applyTagFilter([qualifiedName]);
      void navigate("/");
    },
    [navigate],
  );

  // Total duration for scenes/history. Falls back to the natively obtained value when the DB duration is empty.
  const [nativeDur, setNativeDur] = useState<number | null>(null);
  const [currentSceneIndex, setCurrentSceneIndex] = useState<number | null>(
    null,
  );
  // Player timeupdates are frequent; keep only the current scene in route state.
  const currentSceneRef = useRef<number | null>(null);
  const playerPositionRef = useRef(0);
  const sceneFileRef = useRef(fileId);
  // Mirrored from the video player for the OS media controls.
  const [videoPlaying, setVideoPlaying] = useState(false);
  // The video adjustments side panel. Kept open across files; its element is
  // where the player's adjustment controls render.
  const [adjustmentsOpen, setAdjustmentsOpen] = useState(false);
  const [adjustmentsContainer, setAdjustmentsContainer] =
    useState<HTMLDivElement | null>(null);
  const [imageBgInverted, setImageBgInverted] = useLocalStorage<boolean>(
    IMAGE_BG_INVERTED_KEY,
    false,
    (raw) => raw === "1",
  );
  // Handle for calling the player's seek from a scene click.
  const playerRef = useRef<PlayerHandle>(null);
  const status = useAppStatus();
  // The file's owning workspace (see fileWorkspaceId).
  const wsId = fileWorkspaceId(
    searchParams.get("ws"),
    status.data?.workspaceId,
  );
  // Like a tag filter, showing the file's folder closes the detail to the list.
  // A paired PC's file: shown and played, never changed from here.
  const readOnly = useReadOnly(wsId);
  const onShowFolder = useCallback(
    (path: string) => {
      showFolderInLibrary({ workspaceId: wsId, path });
      void navigate("/");
    },
    [navigate, wsId],
  );

  const thumbVersion = useThumbVersion(fileId, wsId);

  const detail = useQuery({
    queryKey: ["file_get", wsId, fileId],
    queryFn: () => api.fileGet(fileId, wsId),
    enabled: Number.isFinite(fileId) && wsId !== "",
  });
  const kind = detail.data?.kind;
  // Where playback starts: `?t=` wins, else where the file was left last time
  // (settled once per visit; see useResumeStart). Keyed on `?t=` too, so a
  // scene or bookmark opened for the same file is a visit of its own.
  const resumeStart = useResumeStart({
    visitKey: detail.data ? `${wsId}:${fileId}:${explicitStartAt ?? ""}` : null,
    explicit: explicitStartAt,
    resume:
      !fromPlayer && (kind === "video" || kind === "audio")
        ? detail.data?.resumePosition
        : null,
  });
  const startAt = resumeStart.startAt;
  const {
    modalSize,
    toggleModalSize,
    presentation,
    setPresentation,
    isPeek,
    modalRef,
    isFullscreen,
  } = useDetailPresentation({ kind });
  // Viewing an image counts as a play (images have no player to fire onPlay),
  // so it shows up in the play history like videos do.
  useRecordImageView({
    wsId,
    fileId,
    kind,
    // The recorded ids, not this render's: prev/next may have moved on by
    // the time the main process confirms, and it is the viewed image that
    // has left Watch Later.
    onRecorded: (recordedWs, recordedId) => {
      // Keep the played/unplayed list filter in sync (same as VideoPlayer's onPlayed).
      invalidatePlayedSearches(qc);
      // Viewing an image counts as a play, so the main process just consumed
      // this file's Watch Later entry. Mirror that into the cache.
      dropFromWatchLaterCache(qc, recordedWs, recordedId);
    },
  });
  const workspaces = useQuery({
    queryKey: ["workspaces_list"],
    queryFn: api.workspacesList,
  });
  const collections = workspaces.data?.collections ?? [];
  // Watch Later membership for the toggle next to the favorite heart, plus the
  // "W" shortcut that drives that same control.
  const watchLater = useWatchLater();
  const watchLaterRef = useRef<HTMLButtonElement>(null);
  useWatchLaterHotkey({ active: true, buttonRef: watchLaterRef });
  // Opening a file drops it from Watch Later in the main process, but the main
  // process deliberately stays quiet about it so the list doesn't shift while
  // the user is stepping through it with prev/next. Flush the affected caches
  // once, when the detail view closes — this component stays mounted across
  // prev/next, so by then every file viewed this session has left the list.
  //
  // Done unconditionally rather than only when the file looked like a Watch
  // Later entry: the only evidence available here is the workspaces_list cache,
  // which may already have been refetched *after* the main process removed the
  // entry, leaving no trace that it was ever there. Guessing from it silently
  // skips the flush and strands the viewed file in the list. The cost is one
  // refetch on close, and invalidateCollectionSearches only touches
  // collection-scoped searches, not the workspace lists.
  useEffect(() => {
    return () => {
      void qc.invalidateQueries({ queryKey: ["workspaces_list"] });
      invalidateCollectionSearches(qc);
    };
  }, [qc]);
  const owningWorkspace = useMemo(
    () => workspaces.data?.workspaces.find((w) => w.id === wsId) ?? null,
    [workspaces.data?.workspaces, wsId],
  );
  // Serve via the local HTTP server (Chromium's <video> can handle http+Range).
  const mediaBase = status.data?.mediaBase ?? "";
  // Include the workspace ID in the URL path (/ws/<id>/...) to avoid collisions with another DB after switching.
  const mediaSrc = mediaBase && wsId ? mediaSrcOf(mediaBase, wsId, fileId) : "";
  const { onClose, openPlaylist } = useCloseTarget({
    fileId,
    wsId,
    startAt,
    playerRef,
    mediaSrc,
  });

  // The file already on screen, asked for again (a phone's "Play on PC"): the
  // player stays mounted, so nothing else would move or start it. Audio starts
  // again by itself (useAudioDetail).
  const shownRef = useRef({ wsId, fileId, key: location.key });
  useEffect(() => {
    const before = shownRef.current;
    shownRef.current = { wsId, fileId, key: location.key };
    if (before.wsId !== wsId || before.fileId !== fileId) return;
    if (before.key === location.key || !asksToPlay(location.state)) return;
    if (explicitStartAt != null) playerRef.current?.seek(explicitStartAt);
    playerRef.current?.play();
  }, [wsId, fileId, location.key, location.state, explicitStartAt]);

  // Bar suppression, auto-start and video↔audio exclusivity for audio files.
  const {
    isAudio,
    startedHere: audioStartedHere,
    claimPlayback,
    closeIfCurrent: closeAudioIfCurrent,
  } = useAudioDetail({
    file: detail.data ?? undefined,
    wsId,
    mediaBase,
    autoplay,
    startAt,
    explicitStartAt,
    navKey: location.key,
    pauseVideo: () => playerRef.current?.pause(),
    // The peek ends above the bar, so the bar stays — and for audio it is the
    // transport, the compact tile in the sheet having none.
    suppressBar: !isPeek,
  });
  // V / Shift+V step the spectrum pattern while an audio track is on screen
  // (the modal and the side peek alike; the playlist player binds it too).
  useSpectrumPatternHotkey(isAudio);

  const actions = useDetailMutations({
    fileId,
    wsId,
    fileName: detail.data ? fileNameOf(detail.data.relPath) : undefined,
    onIndexEntryRemoved: closeAudioIfCurrent,
    onDeleteFinished: onClose,
    pauseVideo: () => playerRef.current?.pause(),
    // Only when the bar's track *is* this file; a different track playing
    // under a video detail is none of the external player's business.
    pauseAudio: isAudio ? pauseAudio : undefined,
  });

  const toggleImageBgInverted = useCallback(() => {
    setImageBgInverted((prev) => !prev);
  }, [setImageBgInverted]);

  // Reset the total duration when switching files — not on mount, where a
  // player adopting a handed-over <video> has already reported the duration
  // from its layout effect and this would erase it.
  // Resetting the total duration when switching files is a legitimate prop-change initialization, so synchronous setState is allowed.
  const nativeDurFileRef = useRef(fileId);
  useEffect(() => {
    if (nativeDurFileRef.current === fileId) return;
    nativeDurFileRef.current = fileId;
    setNativeDur(null);
  }, [fileId]);

  const { goPrev, goNext, canPrev, canNext, hasList, inList, navBinding } =
    usePrevNextNavigation({
      fileId,
      wsId,
      kind,
      viewRef: modalRef,
    });
  // The way into the playlist from here (see useCloseTarget). Offered only
  // while a list is mounted underneath, and only for a file that list has
  // loaded — the queue is built from that list, and a file it does not hold
  // (opened from the bottom bar after the list moved on) would leave the
  // player starting somewhere else.
  const canOpenPlaylist = inList;

  const d = detail.data;
  const total =
    d?.duration && d.duration > 0 ? d.duration : (nativeDur ?? null);
  const reportVideoPosition = useCallback(
    (position: number) => {
      // The player can report a handoff position before the file-change effect runs.
      sceneFileRef.current = fileId;
      playerPositionRef.current = position;
      const next = sceneIndexAtPosition(total, position, sceneCount);
      if (currentSceneRef.current === next) return;
      currentSceneRef.current = next;
      setCurrentSceneIndex(next);
    },
    [fileId, sceneCount, total],
  );

  useEffect(() => {
    if (sceneFileRef.current !== fileId) {
      sceneFileRef.current = fileId;
      playerPositionRef.current = 0;
    }
    const next = sceneIndexAtPosition(
      total,
      playerPositionRef.current,
      sceneCount,
    );
    if (currentSceneRef.current === next) return;
    currentSceneRef.current = next;
    setCurrentSceneIndex(next);
  }, [fileId, sceneCount, total]);

  // Cover art is served from the thumbnail slot; audio without embedded art is
  // 'done' with no file behind it (see FileRow.hasThumb), so key on both.
  const coverSrc =
    d != null && isAudio && hasThumbFile(d)
      ? thumbUrl(mediaBase, wsId, fileId, thumbVersion)
      : null;

  // A video playing here shows in the OS media controls (#771). There is no
  // queue here, so no previous/next; an audio file plays through the bar,
  // which presents it itself.
  const refreshSession = useMediaSession(
    d?.kind === "video"
      ? {
          title: fileNameOf(d.relPath),
          artist: folderPathOf(d.relPath),
          artwork: hasThumbFile(d)
            ? thumbUrl(mediaBase, wsId, fileId, thumbVersion)
            : null,
          playing: videoPlaying,
          duration: d.duration ?? nativeDur,
          position: () => playerRef.current?.currentTime() ?? null,
          playbackRate: () => playerRef.current?.playbackRate() ?? 1,
          file: { workspaceId: wsId, fileId, kind: "video" },
        }
      : null,
    {
      play: () => {
        if (!videoPlaying) playerRef.current?.togglePlay();
      },
      pause: () => playerRef.current?.pause(),
      seekTo: (sec) => playerRef.current?.seek(sec),
    },
  );

  if (detail.isLoading) {
    return (
      <MediaModal
        onClose={onClose}
        size={modalSize}
        presentation={presentation}
        // The prev/next keys look for layers over this frame, here too.
        containerRef={modalRef}
        t={t}
      >
        <TopBar
          onClose={onClose}
          size={modalSize}
          onToggleSize={toggleModalSize}
          presentation={presentation}
          onSetPresentation={setPresentation}
          t={t}
        />
        <div className="flex w-full flex-col gap-4 px-4 py-4">
          <Skeleton className="aspect-video w-full rounded-card" />
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-24 w-full rounded-card" />
        </div>
      </MediaModal>
    );
  }
  if (!d) {
    return (
      <MediaModal
        onClose={onClose}
        size={modalSize}
        presentation={presentation}
        // The prev/next keys look for layers over this frame, here too.
        containerRef={modalRef}
        t={t}
      >
        <TopBar
          onClose={onClose}
          size={modalSize}
          onToggleSize={toggleModalSize}
          presentation={presentation}
          onSetPresentation={setPresentation}
          t={t}
        />
        <Centered>{t("media.notFound")}</Centered>
      </MediaModal>
    );
  }

  const audioTracks = readEmbeddedTracks(d.meta, "audio");
  const slash = d.relPath.lastIndexOf("/");
  const basename = slash >= 0 ? d.relPath.slice(slash + 1) : d.relPath;
  const dir = slash >= 0 ? d.relPath.slice(0, slash) : "";
  // A file of a collection is still in a real workspace: the one named by wsId.
  const folderPath = folderPathOf(d.relPath);
  const showsAdjustments = d.kind === "video" && !hasHdrTransfer(d.meta);

  return (
    <MediaModal
      onClose={onClose}
      size={modalSize}
      presentation={presentation}
      fullscreen={isFullscreen}
      containerRef={modalRef}
      titleId={titleId}
      t={t}
    >
      {!isFullscreen && (
        <TopBar
          onClose={onClose}
          title={basename}
          titleId={titleId}
          onPrev={goPrev}
          onNext={goNext}
          canPrev={canPrev}
          canNext={canNext}
          prevHint={formatChords(navBinding.prev)}
          nextHint={formatChords(navBinding.next)}
          onOpenPlaylist={hasList ? openPlaylist : undefined}
          canOpenPlaylist={canOpenPlaylist}
          size={modalSize}
          onToggleSize={toggleModalSize}
          presentation={presentation}
          onSetPresentation={setPresentation}
          t={t}
        />
      )}

      <div className="flex min-h-0 flex-1">
        <ScrollArea className="page-scroll min-h-0 min-w-0 flex-1">
          <div className="flex w-full flex-col gap-4 px-4 py-4">
            {/* Player / viewer */}
            {d.kind === "video" ? (
              // In fullscreen, cancel the surrounding padding so the video is
              // edge-to-edge for the first screenful (the rest scrolls below).
              <div className={`flex ${isFullscreen ? "-mx-4 -mt-4" : "gap-4"}`}>
                <div className="min-w-0 flex-1">
                  <VideoPlayer
                    ref={playerRef}
                    id={fileId}
                    src={mediaSrc}
                    remuxed={isRemuxedVideo(d.codec, d.ext)}
                    audioTracks={
                      isRemuxedVideo(d.codec, d.ext) ? audioTracks : undefined
                    }
                    subtitleTracks={readEmbeddedTracks(d.meta, "subtitle")}
                    subtitleAudioLanguage={
                      needsVideoPreview(d.codec) || audioTracks.length === 1
                        ? audioTracks[0]?.language
                        : undefined
                    }
                    subtitleKey={subtitlePreferenceKey(wsId, d.relPath)}
                    videoAdjustments={
                      showsAdjustments
                        ? {
                            open: adjustmentsOpen,
                            onOpenChange: setAdjustmentsOpen,
                            container: adjustmentsContainer,
                          }
                        : undefined
                    }
                    duration={d.duration}
                    width={d.width}
                    height={d.height}
                    mediaBase={mediaBase}
                    wsId={wsId}
                    startAt={startAt}
                    autoplay={autoplay}
                    // The server can end a video preview that stops reading.
                    reopenOnNetworkError={needsVideoPreview(d.codec)}
                    fallbackToPreview={switchesToPreview(d.codec)}
                    navKeys={navBinding}
                    fullscreenTargetRef={modalRef}
                    zoomable
                    bookmarks={d.bookmarks}
                    bookmarkPending={actions.pending.bookmark}
                    onAddBookmark={readOnly ? undefined : actions.addBookmark}
                    onRemoveBookmark={
                      readOnly ? undefined : actions.removeBookmark
                    }
                    exportPending={actions.pending.export}
                    onExportFrame={readOnly ? undefined : actions.exportFrame}
                    onNativeDuration={setNativeDur}
                    onPositionChange={reportVideoPosition}
                    onPlayed={() => {
                      invalidatePlayedSearches(qc);
                      dropFromWatchLaterCache(qc, wsId, fileId);
                    }}
                    // Video demands attention, background audio yields. Pause rather
                    // than close, so the bar stays visible and the user can resume.
                    onPlaybackStart={claimPlayback}
                    onPlayingChange={setVideoPlaying}
                    onTimingChange={refreshSession}
                    t={t}
                  />
                </div>
                {showsAdjustments && adjustmentsOpen && (
                  <div
                    ref={setAdjustmentsContainer}
                    data-slot="video-adjustments-panel"
                    // A sidebar as tall as the video beside it, so the scene
                    // strip and the rest of the detail view span the full width.
                    className="contents"
                  />
                )}
              </div>
            ) : d.kind === "audio" ? (
              // In the peek the bottom bar stays on screen as the transport, so
              // the sheet shows the track as a tile rather than a second stage.
              isPeek ? (
                <AudioCompact
                  file={d}
                  wsId={wsId}
                  mediaBase={mediaBase}
                  coverSrc={coverSrc}
                />
              ) : (
                <AudioStage
                  file={d}
                  wsId={wsId}
                  mediaBase={mediaBase}
                  coverSrc={coverSrc}
                />
              )
            ) : (
              <ZoomableImage
                // Another file starts at fit.
                key={mediaSrc}
                src={mediaSrc}
                alt={d.relPath}
                inverted={imageBgInverted}
                t={t}
              />
            )}

            {/* Resumed where it was left: say so, and offer the way back to
              zero. Audio only when this view started the track itself —
              opened without autoplay nothing has started, and a track found
              already playing in the bar was left where it was. */}
            {resumeStart.resumed &&
              (d.kind === "video" ||
                (d.kind === "audio" && audioStartedHere)) && (
                <ResumeNotice
                  sec={resumeStart.startAt}
                  onStartOver={() => {
                    if (d.kind === "video") playerRef.current?.seek(0);
                    else if (isCurrentAudio(fileId, wsId)) seekAudio(0);
                    resumeStart.dismiss();
                  }}
                  t={t}
                />
              )}

            {/* Title + controls */}
            <DetailActions
              detail={d}
              basename={basename}
              dir={dir}
              fileId={fileId}
              wsId={wsId}
              mediaSrc={mediaSrc}
              collections={collections}
              imageBgInverted={imageBgInverted}
              onToggleImageBg={toggleImageBgInverted}
              onOpenExternal={actions.openExternal}
              onDeleteFromIndex={() => void actions.deleteFromIndex()}
              onAddToCollection={actions.addToCollection}
              onRemoveFromCollection={actions.removeFromCollection}
              onShowFolder={
                wsId && isNormalizedFolderPath(folderPath)
                  ? () => onShowFolder(folderPath)
                  : undefined
              }
              readOnly={readOnly}
              t={t}
            />

            {/* Scenes: evenly spaced thumbnails. Click to seek to that position. */}
            {d.kind === "video" && total && (
              <Scenes
                id={fileId}
                total={total}
                width={d.width}
                height={d.height}
                currentSceneIndex={currentSceneIndex}
                mediaBase={mediaBase}
                wsId={wsId}
                thumbOffsetSec={d.thumbOffsetSec}
                pendingThumbSec={actions.pendingThumbSec}
                // Status alone, not hasThumbFile: a video marked done always has
                // a frame behind it, and the scene picker shows the slot itself.
                mainThumbUrl={
                  d.thumbStatus === "done"
                    ? thumbUrl(mediaBase, wsId, fileId, thumbVersion)
                    : null
                }
                mainThumbPending={actions.pending.mainThumb}
                onSeek={(sec) => playerRef.current?.seek(sec)}
                onSetMainThumb={readOnly ? undefined : actions.setMainThumb}
                t={t}
              />
            )}

            {/* User-curated scene bookmarks. Hidden when empty (the player has a button to add one). */}
            {d.kind === "video" && d.bookmarks.length > 0 && (
              <SceneBookmarks
                id={fileId}
                bookmarks={d.bookmarks}
                mediaBase={mediaBase}
                wsId={wsId}
                thumbOffsetSec={d.thumbOffsetSec}
                pendingThumbSec={actions.pendingThumbSec}
                onSeek={(sec) => playerRef.current?.seek(sec)}
                onRemove={readOnly ? undefined : actions.removeBookmark}
                onSetMainThumb={readOnly ? undefined : actions.setMainThumb}
                t={t}
              />
            )}

            {/* Rating + tags */}
            <RatingTagsCard
              detail={d}
              // Whichever separator the path was stored with: a folder must
              // never be offered as part of the name.
              basename={fileNameOf(d.relPath)}
              fileId={fileId}
              wsId={wsId}
              watchLater={watchLater}
              watchLaterRef={watchLaterRef}
              onRate={actions.setRating}
              onAddTag={actions.addTag}
              onRemoveTag={actions.removeTag}
              onTagClick={onTagFilter}
              readOnly={readOnly}
              t={t}
            />

            {/* Note. One card per file, so leaving a file writes what was
              typed in it (see NoteCard). A paired PC's file shows its note
              only when it has one. */}
            {(!readOnly || d.note) && (
              <Suspense fallback={null}>
                <NoteCard
                  key={`${wsId}:${fileId}`}
                  fileId={fileId}
                  wsId={wsId}
                  note={d.note}
                  readOnly={readOnly}
                />
              </Suspense>
            )}

            {/* Metadata chips */}
            <MetaChips
              detail={d}
              wsId={wsId}
              workspaceLabel={owningWorkspace?.label ?? null}
              workspacePath={owningWorkspace?.path ?? null}
              total={total}
              t={t}
              lang={lang}
            />

            {d.kind === "image" && (
              <PhotoDetailsCard
                // Its own prefix: a key shared with DownloadOriginCard, its
                // sibling, makes React draw one of them twice.
                key={`photo-details:${wsId}:${fileId}`}
                id={fileId}
                workspaceId={wsId}
              />
            )}

            <DownloadOriginCard
              key={`${wsId}:${fileId}`}
              id={fileId}
              workspaceId={wsId}
            />

            <PlayHistory history={d.playHistory} t={t} lang={lang} />
          </div>
        </ScrollArea>
      </div>
    </MediaModal>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full items-center justify-center text-muted">
      {children}
    </div>
  );
}

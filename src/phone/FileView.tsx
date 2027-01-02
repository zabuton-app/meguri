import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChevronLeft, MonitorPlay } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/ipc/client";
import { useI18n } from "@/i18n/I18nProvider";
import { useMediaSession } from "@/hooks/useMediaSession";
import { useWatchLater } from "@/hooks/useWatchLater";
import { invalidateCollectionSearches } from "@/lib/queryCache";
import { mediaSrcOf } from "@/lib/mediaSrc";
import { hasThumbFile, thumbUrl } from "@/lib/thumbUrl";
import { fileNameOf, folderPathOf } from "@/lib/relPath";
import type { FileDetail, FileRow } from "@/ipc/types";
import { resolveStartAt } from "@shared/resume";
import { isRemuxedVideo } from "@shared/playbackTracks";
import { LoadFailed } from "./WorkspacePicker";
import { Panel } from "./Frame";
import { useWide } from "./useWide";
import { FileInfo } from "./FileInfo";
import { AudioPlayer } from "./player/AudioPlayer";
import { useAudioActions, useLoadedAudio } from "./player/audioContext";
import { SceneStrip, sceneTimes } from "./player/SceneStrip";
import { VideoPlayer } from "./player/VideoPlayer";
import { frameUrl } from "./player/framePreview";
import { usePlayer } from "./player/usePlayer";
import type { StepDir } from "./neighbors";
import type { OpenFile } from "./ResultList";
import { MediaStage } from "./MediaStage";
import { Thumb } from "./Thumb";
import { canPlayOnPc } from "./remote/canPlayOnPc";
import { useRemote } from "./remote/remoteContext";
import { usePlayRecording, useRecordView } from "./recording";

interface Props {
  workspaceId: string;
  fileId: number;
  onBack: () => void;
  /** The workspace's name, shown in the top bar. */
  label?: string;
  /**
   * Opens the next (1) or previous (-1) file from `from`; resolves false when
   * there is none, or when another file is open by then. `play` is whether
   * the file it opens starts playing; without it, only audio does.
   */
  onStep?: (dir: StepDir, from: OpenFile, play?: boolean) => Promise<boolean>;
  /** The open file's result row, when the list or a step opened it. */
  row?: FileRow;
  /** The row a step would open that way, from the library's current results. */
  peek?: (dir: StepDir) => FileRow | "more" | null;
  /** Start a video once loaded: a step from the OS controls while playing. */
  autoPlay?: boolean;
  /** Seconds to start at, rather than where the file was left. */
  startAt?: number;
  /** Start where the file was left. */
  resume?: boolean;
}

export function FileView({
  workspaceId,
  fileId,
  onBack,
  label,
  onStep,
  row,
  peek,
  autoPlay,
  startAt: explicitStart,
  resume = false,
}: Props) {
  const { t } = useI18n();
  const wide = useWide();
  const watchLater = useWatchLater();
  const onWatchLaterEdited = useRefreshOnClose();
  const q = useQuery({
    queryKey: ["file_get", workspaceId, fileId],
    queryFn: () => api.fileGet(fileId, workspaceId),
    // Read anew each time: it may have been played on the PC since, and would
    // otherwise start at an older place and overwrite the newer one.
    gcTime: 0,
  });
  const file = q.data;
  useRecordView(file && { workspaceId, id: fileId, kind: file.kind });
  const playable = file && file.kind !== "image" ? file : null;
  const src = mediaSrcOf(location.origin, workspaceId, fileId);
  const video = playable?.kind === "video" ? playable : null;
  // Here rather than in the player: the scene strip under the file info
  // drives the same player as the media box.
  const { startAt } = resolveStartAt({
    explicit: explicitStart,
    resume: playable?.resumePosition,
    enabled: resume,
  });
  const report = usePlayRecording(video && { workspaceId, id: fileId });
  const videoPlayer = usePlayer({
    // Nothing before the file is here: where it starts comes with it.
    src: video ? src : "",
    remuxed: !!video && isRemuxedVideo(video.codec, video.ext),
    duration: playable?.duration ?? null,
    autoPlay,
    startAt,
    report,
  });

  // Audio plays in the app's one element, so that it outlives this view. The
  // list and a step have loaded it by now; a link or the browser's forward
  // has not.
  const audio = useLoadedAudio();
  const { open, pause, setStepper } = useAudioActions();
  const audioFile = playable?.kind === "audio" ? playable : null;
  const audioLoaded =
    audio.file?.id === fileId && audio.file.workspaceId === workspaceId;
  useEffect(() => {
    if (audioFile && !audioLoaded)
      open({ ...audioFile, workspaceId }, true, startAt);
  }, [audioFile, audioLoaded, open, workspaceId, startAt]);
  const stepsAudio = audioFile !== null && onStep !== undefined;
  useEffect(() => {
    if (!stepsAudio) return;
    setStepper(
      (dir, play) => void onStep?.(dir, { workspaceId, id: fileId }, play),
    );
    return () => setStepper(null);
  }, [stepsAudio, onStep, setStepper, workspaceId, fileId]);

  // One thing sounds at a time, as on the desktop: a video that starts pauses
  // the audio, which stays loaded.
  const videoPlaying = videoPlayer.playing;
  useEffect(() => {
    if (videoPlaying) pause();
  }, [videoPlaying, pause]);

  const player = audioFile && audioLoaded ? audio.player : videoPlayer;

  // Carries on on the host from where it is here, and stops here.
  const remote = useRemote();
  const playOnPc = () => {
    player.pause();
    remote.playOnPc(
      { workspaceId, fileId },
      player.position > 0 ? player.position : undefined,
    );
  };

  // The lock screen and the media notification (#890). Audio has its own
  // entry, in the AudioProvider; pictures leave it.
  const stepFromOs =
    onStep &&
    ((dir: StepDir) =>
      void onStep(dir, { workspaceId, id: fileId }, videoPlayer.playing));
  useMediaSession(
    video
      ? {
          title: fileNameOf(video.relPath),
          artist: folderPathOf(video.relPath),
          artwork: hasThumbFile(video)
            ? thumbUrl(location.origin, workspaceId, video.id)
            : null,
          playing: videoPlayer.playing,
          duration: videoPlayer.duration,
          position: () => videoPlayer.position,
          playbackRate: () => videoPlayer.speed,
        }
      : null,
    {
      play: () => videoPlayer.play(),
      pause: () => videoPlayer.pause(),
      seekTo: videoPlayer.canSeek ? (sec) => videoPlayer.seek(sec) : undefined,
      previous: stepFromOs && (() => stepFromOs(-1)),
      next: stepFromOs && (() => stepFromOs(1)),
    },
  );

  let media: ReactNode = null;
  if (file?.kind === "image")
    media = (
      <ImageMedia
        file={file}
        workspaceId={workspaceId}
        src={src}
        name={fileNameOf(file.relPath)}
      />
    );
  else if (playable) {
    const poster = hasThumbFile(playable)
      ? (thumbUrl(location.origin, workspaceId, playable.id) ?? undefined)
      : undefined;
    const bookmarks = playable.bookmarks.map((b) => b.sec);
    media =
      playable.kind === "video" ? (
        <VideoPlayer
          player={player}
          poster={poster}
          bookmarks={bookmarks}
          frameAt={(sec) => frameUrl(location.origin, workspaceId, fileId, sec)}
        />
      ) : (
        <AudioPlayer player={player} cover={poster} bookmarks={bookmarks} />
      );
  }
  // Until the file is here, its row's thumbnail holds the box, so a swipe
  // still has something to take hold of.
  else if (row) media = <RowThumb row={row} />;

  return (
    // The dialog (tablet) or the screen (phone) scrolls this view. Its
    // background is passed down so the bar, held at the top while the rest
    // scrolls under it, covers what passes beneath (#872).
    <div className="flex flex-col gap-2 bg-inherit p-2 text-fg">
      {/* On the phone the bar is on the frame, whose color a theme may clear:
          the blur then keeps the label readable over what passes beneath. */}
      <div
        data-slot={wide ? undefined : "title-bar"}
        className="sticky top-0 z-10 flex min-h-11 items-center gap-1 bg-inherit text-fg backdrop-blur-md"
      >
        <button
          type="button"
          onClick={onBack}
          aria-label={t("phone.back")}
          className="flex h-11 w-11 items-center justify-center rounded-[10px]"
        >
          <ChevronLeft className="h-6 w-6" aria-hidden />
        </button>
        {label && <span className="min-w-0 truncate text-[15px]">{label}</span>}
      </div>
      {/* Always this element in this place, loading or loaded, so the swipe
          in progress survives the file arriving. Only the media box takes
          the swipe and moves. */}
      {media && (
        <Panel className="overflow-hidden">
          <MediaStage
            peek={peek}
            onStep={
              onStep && ((dir) => onStep(dir, { workspaceId, id: fileId }))
            }
          >
            {media}
          </MediaStage>
        </Panel>
      )}
      {q.isError ? (
        <Panel className="p-4">
          <LoadFailed onRetry={() => void q.refetch()} />
        </Panel>
      ) : !file ? (
        q.isSuccess && (
          <Panel className="p-4">
            <p className="text-center text-muted">{t("phone.fileGone")}</p>
          </Panel>
        )
      ) : (
        <FileInfo
          file={file}
          watchLater={watchLater}
          onWatchLaterEdited={onWatchLaterEdited}
          actions={
            canPlayOnPc(remote.host, { workspaceId, kind: file.kind }) && (
              <button
                type="button"
                onClick={playOnPc}
                className="flex min-h-11 items-center gap-2 self-start rounded-[10px] bg-surface px-3 text-[15px]"
              >
                <MonitorPlay className="h-5 w-5 text-primary" aria-hidden />
                {t("phone.remote.playOnPc")}
              </button>
            )
          }
        >
          {playable?.kind === "video" && player.duration !== null && (
            <SceneStrip
              scenes={sceneTimes(
                player.duration,
                playable.bookmarks.map((b) => b.sec),
              )}
              position={player.position}
              onSeek={(sec) => player.seek(sec)}
              frameAt={(sec) =>
                frameUrl(location.origin, workspaceId, fileId, sec)
              }
            />
          )}
        </FileInfo>
      )}
      {file && (file.tags.length > 0 || file.note) && (
        <Panel className="flex flex-col gap-2 p-3">
          {file.tags.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {file.tags.map((tag) => (
                <li
                  key={tag.id}
                  className="rounded-[10px] bg-surface px-2.5 py-1 text-sm"
                >
                  {tag.namespace ? `${tag.namespace}:${tag.name}` : tag.name}
                </li>
              ))}
            </ul>
          )}
          {file.note && (
            <p className="text-sm break-words whitespace-pre-wrap">
              {file.note}
            </p>
          )}
        </Panel>
      )}
    </div>
  );
}

/**
 * Refreshes the collections' lists for a Watch Later edit, but not before the
 * file closes: a list read again without the open file would leave a swipe
 * nowhere to go from. An edit that succeeds after that refreshes them at once.
 */
function useRefreshOnClose(): () => void {
  const qc = useQueryClient();
  const open = useRef(false);
  const edited = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      if (edited.current) invalidateCollectionSearches(qc);
    };
  }, [qc]);
  return useCallback(() => {
    if (open.current) edited.current = true;
    else invalidateCollectionSearches(qc);
  }, [qc]);
}

// The row's thumbnail at the row's shape (16:9 when unknown).
function RowThumb({ row }: { row: FileRow }) {
  const ratio = row.width && row.height ? row.width / row.height : 16 / 9;
  return (
    <div className="flex w-full" style={{ aspectRatio: ratio }}>
      <Thumb
        file={row}
        contain
        className="h-full w-full bg-transparent"
        iconClassName="h-12 w-12"
      />
    </div>
  );
}

// The thumbnail sits under the full image until it loads, so a step never
// shows an empty box.
function ImageMedia({
  file,
  workspaceId,
  src,
  name,
}: {
  file: FileDetail;
  workspaceId: string;
  src: string;
  name: string;
}) {
  const [loaded, setLoaded] = useState(false);
  const under =
    !loaded && hasThumbFile(file)
      ? thumbUrl(location.origin, workspaceId, file.id)
      : null;
  // Holds the box at the image's shape (16:9 when unknown) while it is not
  // there yet; once loaded, an unknown shape is the image's own.
  const ratio =
    file.width && file.height
      ? file.width / file.height
      : loaded
        ? undefined
        : 16 / 9;
  return (
    <div className="relative" style={{ aspectRatio: ratio }}>
      {under && (
        <img
          src={under}
          alt=""
          aria-hidden
          draggable={false}
          className="absolute inset-0 h-full w-full object-contain"
        />
      )}
      <img
        src={src}
        alt={name}
        onLoad={() => setLoaded(true)}
        // A mouse drag on it is a swipe, not the browser's image drag.
        draggable={false}
        className="relative w-full object-contain"
      />
    </div>
  );
}

import { useState, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/ipc/client";
import { useI18n } from "@/i18n/I18nProvider";
import { mediaSrcOf } from "@/lib/mediaSrc";
import { hasThumbFile, thumbUrl } from "@/lib/thumbUrl";
import { fileNameOf } from "@/lib/relPath";
import type { FileDetail, FileRow } from "@/ipc/types";
import { isRemuxedVideo } from "@shared/playbackTracks";
import { LoadFailed } from "./WorkspacePicker";
import { Panel } from "./Frame";
import { FileInfo } from "./FileInfo";
import { AudioPlayer } from "./player/AudioPlayer";
import { SceneStrip, sceneTimes } from "./player/SceneStrip";
import { VideoPlayer } from "./player/VideoPlayer";
import { frameUrl } from "./player/framePreview";
import { usePlayer } from "./player/usePlayer";
import type { StepDir } from "./neighbors";
import { MediaStage } from "./MediaStage";
import { Thumb } from "./Thumb";

interface Props {
  workspaceId: string;
  fileId: number;
  onBack: () => void;
  /** The workspace's name, shown in the top bar. */
  label?: string;
  /** Opens the next (1) or previous (-1) file; resolves false when there is none. */
  onStep?: (dir: StepDir) => Promise<boolean>;
  /** The open file's result row, when the list or a step opened it. */
  row?: FileRow;
  /** The row a step would open that way, from the library's current results. */
  peek?: (dir: StepDir) => FileRow | "more" | null;
}

export function FileView(props: Props) {
  return <FileContent {...props} />;
}

function FileContent({
  workspaceId,
  fileId,
  onBack,
  label,
  onStep,
  row,
  peek,
}: Props) {
  const { t } = useI18n();
  const q = useQuery({
    queryKey: ["file_get", workspaceId, fileId],
    queryFn: () => api.fileGet(fileId, workspaceId),
  });
  const file = q.data;

  const back = (
    <div className="flex min-h-11 items-center gap-1 text-fg">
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
  );

  // Only the media box takes the swipe and moves.
  const stage = (media: ReactNode) => (
    <Panel className="overflow-hidden">
      <MediaStage peek={peek} onStep={onStep}>
        {media}
      </MediaStage>
    </Panel>
  );
  // Until the file is here, its row's thumbnail holds the box, so a swipe
  // still has something to take hold of.
  const placeholder = row && stage(<RowThumb row={row} />);

  if (q.isError)
    return (
      <div className="flex flex-col gap-2 p-2">
        {back}
        {placeholder}
        <Panel className="p-4">
          <LoadFailed onRetry={() => void q.refetch()} />
        </Panel>
      </div>
    );
  if (!file)
    return (
      <div className="flex flex-col gap-2 p-2">
        {back}
        {placeholder}
        {q.isSuccess && (
          <Panel className="p-4">
            <p className="text-center text-muted">{t("phone.fileGone")}</p>
          </Panel>
        )}
      </div>
    );

  const name = fileNameOf(file.relPath);
  const src = mediaSrcOf(location.origin, workspaceId, file.id);

  return (
    <div className="flex flex-col gap-2 p-2 text-fg">
      {back}
      {file.kind === "image" ? (
        <>
          {stage(
            <ImageMedia
              file={file}
              workspaceId={workspaceId}
              src={src}
              name={name}
            />,
          )}
          <FileInfo file={file} />
        </>
      ) : (
        <PlayableFile
          file={file}
          workspaceId={workspaceId}
          src={src}
          stage={stage}
        />
      )}
      {(file.tags.length > 0 || file.note) && (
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
          className="absolute inset-0 h-full w-full object-contain"
        />
      )}
      <img
        src={src}
        alt={name}
        onLoad={() => setLoaded(true)}
        className="relative w-full object-contain"
      />
    </div>
  );
}

function PlayableFile({
  file,
  workspaceId,
  src,
  stage,
}: {
  file: FileDetail;
  workspaceId: string;
  src: string;
  stage: (media: ReactNode) => ReactNode;
}) {
  const player = usePlayer({
    src,
    remuxed: file.kind === "video" && isRemuxedVideo(file.codec, file.ext),
    duration: file.duration,
  });
  const poster = hasThumbFile(file)
    ? (thumbUrl(location.origin, workspaceId, file.id) ?? undefined)
    : undefined;
  const bookmarks = file.bookmarks.map((b) => b.sec);
  return (
    <>
      {stage(
        file.kind === "video" ? (
          <VideoPlayer
            player={player}
            poster={poster}
            bookmarks={bookmarks}
            frameAt={(sec) =>
              frameUrl(location.origin, workspaceId, file.id, sec)
            }
          />
        ) : (
          <AudioPlayer player={player} cover={poster} bookmarks={bookmarks} />
        ),
      )}
      <FileInfo file={file}>
        {file.kind === "video" && player.duration !== null && (
          <SceneStrip
            scenes={sceneTimes(player.duration, bookmarks)}
            position={player.position}
            onSeek={(sec) => player.seek(sec)}
            frameAt={(sec) =>
              frameUrl(location.origin, workspaceId, file.id, sec)
            }
          />
        )}
      </FileInfo>
    </>
  );
}

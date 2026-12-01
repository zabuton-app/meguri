import type { ReactNode } from "react";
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
import { useSwipe } from "./useSwipe";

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

export function FileView({ onStep, ...props }: Props) {
  if (!onStep) return <FileContent {...props} />;
  return (
    <SwipeArea onSwipe={onStep}>
      <FileContent {...props} />
    </SwipeArea>
  );
}

// Around every state of the file (loading, failed, gone), so a swipe also
// passes over one that did not load. As tall as the screen, so there is
// something to swipe on before the file arrives: flex-1 in the phone's flex
// column, min-h-full against the tablet dialog's fixed height.
function SwipeArea({
  onSwipe,
  children,
}: {
  onSwipe: (dir: StepDir) => Promise<boolean>;
  children: ReactNode;
}) {
  const { ref, style } = useSwipe(onSwipe);
  return (
    <div ref={ref} style={style} className="min-h-full flex-1">
      {children}
    </div>
  );
}

function FileContent({
  workspaceId,
  fileId,
  onBack,
  label,
}: Omit<Props, "onStep">) {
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

  if (q.isError)
    return (
      <div className="flex flex-col gap-2 p-2">
        {back}
        <Panel className="p-4">
          <LoadFailed onRetry={() => void q.refetch()} />
        </Panel>
      </div>
    );
  if (!file)
    return (
      <div className="flex flex-col gap-2 p-2">
        {back}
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
          <Panel className="overflow-hidden">
            <img src={src} alt={name} className="w-full object-contain" />
          </Panel>
          <FileInfo file={file} />
        </>
      ) : (
        <PlayableFile file={file} workspaceId={workspaceId} src={src} />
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

function PlayableFile({
  file,
  workspaceId,
  src,
}: {
  file: FileDetail;
  workspaceId: string;
  src: string;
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
      <Panel className="overflow-hidden">
        {file.kind === "video" ? (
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
        )}
      </Panel>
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

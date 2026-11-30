import { useQuery } from "@tanstack/react-query";
import { api } from "@/ipc/client";
import { useI18n } from "@/i18n/I18nProvider";
import { mediaSrcOf } from "@/lib/mediaSrc";
import { hasThumbFile, thumbUrl } from "@/lib/thumbUrl";
import { dirOf, fileNameOf } from "@/lib/relPath";
import { formatDuration, formatSize } from "@/lib/format";
import { LoadFailed } from "./WorkspacePicker";

interface Props {
  workspaceId: string;
  fileId: number;
  onBack: () => void;
}

export function FileView({ workspaceId, fileId, onBack }: Props) {
  const { t } = useI18n();
  const q = useQuery({
    queryKey: ["file_get", workspaceId, fileId],
    queryFn: () => api.fileGet(fileId, workspaceId),
  });
  const file = q.data;

  const back = (
    <button
      type="button"
      onClick={onBack}
      className="min-h-11 rounded border px-4"
    >
      {t("phone.back")}
    </button>
  );

  if (q.isError)
    return (
      <div className="p-3">
        {back}
        <LoadFailed onRetry={() => void q.refetch()} />
      </div>
    );
  if (!file)
    return (
      <div className="p-3">
        {back}
        {q.isSuccess && (
          <p className="p-4 text-center text-muted">{t("phone.fileGone")}</p>
        )}
      </div>
    );

  const name = fileNameOf(file.relPath);
  const folder = dirOf(file.relPath);
  const src = mediaSrcOf(location.origin, workspaceId, file.id);
  const poster = hasThumbFile(file)
    ? (thumbUrl(location.origin, workspaceId, file.id) ?? undefined)
    : undefined;
  const facts = [
    file.kind === "image" && file.width && file.height
      ? `${file.width}×${file.height}`
      : formatDuration(file.duration, { hours: true }),
    formatSize(file.size),
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-3 p-3">
      <div>{back}</div>
      {file.kind === "video" ? (
        <video
          src={src}
          poster={poster}
          controls
          playsInline
          preload="metadata"
          className="w-full bg-black"
        />
      ) : file.kind === "audio" ? (
        <>
          {poster && (
            <img src={poster} alt="" className="w-full object-contain" />
          )}
          <audio src={src} controls preload="metadata" className="w-full" />
        </>
      ) : (
        <img src={src} alt={name} className="w-full object-contain" />
      )}
      <h1 className="text-lg font-medium break-words">{name}</h1>
      {folder && <p className="text-sm break-words text-muted">{folder}</p>}
      {facts.length > 0 && (
        <p className="text-sm text-muted">{facts.join(" · ")}</p>
      )}
      {file.tags.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {file.tags.map((tag) => (
            <li
              key={tag.id}
              className="rounded-full border border-border px-3 py-1 text-sm"
            >
              {tag.namespace ? `${tag.namespace}:${tag.name}` : tag.name}
            </li>
          ))}
        </ul>
      )}
      {file.note && (
        <p className="text-sm break-words whitespace-pre-wrap">{file.note}</p>
      )}
    </div>
  );
}

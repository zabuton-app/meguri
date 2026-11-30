import { ChevronLeft, Heart } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/ipc/client";
import { useI18n } from "@/i18n/I18nProvider";
import { mediaSrcOf } from "@/lib/mediaSrc";
import { hasThumbFile, thumbUrl } from "@/lib/thumbUrl";
import { dirOf, fileNameOf } from "@/lib/relPath";
import { formatDuration, formatSize } from "@/lib/format";
import { LoadFailed } from "./WorkspacePicker";
import { Panel } from "./Frame";

interface Props {
  workspaceId: string;
  fileId: number;
  onBack: () => void;
  /** The workspace's name, shown in the top bar. */
  label?: string;
}

export function FileView({ workspaceId, fileId, onBack, label }: Props) {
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
    <div className="flex flex-col gap-2 p-2 text-fg">
      {back}
      <Panel className="overflow-hidden">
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
      </Panel>
      <Panel className="flex flex-col gap-1 p-3">
        <h1 className="text-[17px] font-semibold break-words">{name}</h1>
        {folder && (
          <p className="text-[13px] break-words text-muted">{folder}</p>
        )}
        {facts.length > 0 && (
          <p className="text-[13px] text-muted">{facts.join(" · ")}</p>
        )}
        {(file.favorite > 0 || file.rating > 0) && (
          <div className="flex items-center gap-3 pt-1">
            {file.favorite > 0 && (
              <Heart
                className="h-5 w-5 text-error"
                fill="currentColor"
                role="img"
                aria-label={t("phone.favorites")}
              />
            )}
            {file.rating > 0 && (
              <span
                role="img"
                aria-label={t("phone.rating", { n: file.rating })}
                className="text-base text-warn"
              >
                {"★".repeat(file.rating)}
                {"☆".repeat(Math.max(0, 5 - file.rating))}
              </span>
            )}
          </div>
        )}
      </Panel>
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

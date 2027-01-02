import { Download, Heart } from "lucide-react";
import type { ReactNode } from "react";
import type { FileDetail } from "@/ipc/types";
import { useI18n } from "@/i18n/I18nProvider";
import { FavoriteButton } from "@/components/FavoriteButton";
import { RatingButton } from "@/components/RatingButton";
import { WatchLaterButton } from "@/components/WatchLaterButton";
import type { WatchLaterMembership } from "@/hooks/useWatchLater";
import { isRemoteId } from "@/lib/remote";
import { downloadSrcOf } from "@/lib/mediaSrc";
import { dirOf, fileNameOf } from "@/lib/relPath";
import { formatDuration, formatSize } from "@/lib/format";
import { Panel } from "./Frame";

export function FileInfo({
  file,
  watchLater,
  onWatchLaterEdited,
  actions,
  children,
}: {
  file: FileDetail;
  watchLater: WatchLaterMembership;
  /** Refreshes the Watch Later list, now or once the file closes. */
  onWatchLaterEdited: () => void;
  /** A line of buttons under the facts. */
  actions?: ReactNode;
  /** Under the facts and the actions. */
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const name = fileNameOf(file.relPath);
  const folder = dirOf(file.relPath);
  const facts = [
    file.kind === "image" && file.width && file.height
      ? `${file.width}×${file.height}`
      : formatDuration(file.duration, { hours: true }),
    formatSize(file.size),
  ].filter(Boolean);

  return (
    <Panel className="flex flex-col gap-1 p-3">
      <h1 className="text-[17px] font-semibold break-words">{name}</h1>
      {folder && <p className="text-[13px] break-words text-muted">{folder}</p>}
      {facts.length > 0 && (
        <p className="text-[13px] text-muted">{facts.join(" · ")}</p>
      )}
      {/* Fits a 360 px phone on one line; a larger text size wraps it. */}
      <div className="flex flex-wrap items-center gap-1 pt-1">
        {isRemoteId(file.workspaceId) ? (
          <Marks file={file} />
        ) : (
          <>
            <WatchLaterButton
              fileId={file.id}
              workspaceId={file.workspaceId}
              watchLater={watchLater}
              size={22}
              className="h-11 w-11"
              deferListRefresh={onWatchLaterEdited}
            />
            <FavoriteButton
              fileId={file.id}
              workspaceId={file.workspaceId}
              favorite={file.favorite}
              size={22}
              className="h-11 w-11"
            />
            <RatingButton
              fileId={file.id}
              workspaceId={file.workspaceId}
              rating={file.rating}
              size={22}
              starClassName="flex h-11 w-8 items-center justify-center"
            />
          </>
        )}
        <a
          href={downloadSrcOf(location.origin, file.workspaceId, file.id)}
          download
          aria-label={t("phone.download")}
          className="ml-auto flex h-11 w-11 items-center justify-center rounded-lg text-muted"
        >
          <Download className="h-5 w-5" />
        </a>
      </div>
      {actions}
      {children}
    </Panel>
  );
}

/** Another PC's file: its favorite and rating are shown, not set. */
export function Marks({
  file,
}: {
  file: Pick<FileDetail, "favorite" | "rating">;
}) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-3">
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
          aria-label={t("rating.value", { n: file.rating })}
          className="text-base text-warn"
        >
          {"★".repeat(file.rating)}
          {"☆".repeat(Math.max(0, 5 - file.rating))}
        </span>
      )}
    </div>
  );
}

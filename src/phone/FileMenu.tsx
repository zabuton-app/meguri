import type { ReactNode } from "react";
import { Clock, Heart, MonitorPlay } from "lucide-react";
import { RatingStars } from "@/components/RatingStars";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  useSetFavorite,
  useSetRating,
  useSetWatchLater,
} from "@/hooks/useFileMarks";
import type { WatchLaterMembership } from "@/hooks/useWatchLater";
import { useI18n } from "@/i18n/I18nProvider";
import type { FileRow } from "@/ipc/types";
import { fileNameOf } from "@/lib/relPath";
import { cn } from "@/lib/utils";
import { canPlayOnPc } from "./remote/canPlayOnPc";
import { useRemote } from "./remote/remoteContext";

/** What a long press on a result opens: a sheet of the edits a phone can make.
 *  It closes after one, and a failed edit says so in a toast. */
export function FileMenu({
  file,
  watchLater,
  onClose,
}: {
  file: FileRow;
  watchLater: WatchLaterMembership;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const setFavorite = useSetFavorite();
  const setRating = useSetRating();
  const setWatchLater = useSetWatchLater();
  const target = { fileId: file.id, workspaceId: file.workspaceId };
  const queued = watchLater.has(file.workspaceId, file.id);
  const favorite = !!file.favorite;
  const remote = useRemote();

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="top-auto bottom-0 flex translate-y-0 flex-col rounded-b-none p-3 pb-[max(--spacing(3),calc(env(safe-area-inset-bottom)/var(--phone-scale,1)))]"
      >
        <DialogTitle className="truncate px-3 py-2 text-[15px]">
          {fileNameOf(file.relPath)}
        </DialogTitle>
        <MenuRow
          icon={
            <Clock
              className={cn("h-5 w-5 text-primary", queued && "fill-current")}
              aria-hidden
            />
          }
          label={queued ? t("watchLater.remove") : t("watchLater.add")}
          disabled={!watchLater.id}
          onClick={() => {
            setWatchLater.mutate({ ...target, next: !queued });
            onClose();
          }}
        />
        <MenuRow
          icon={
            <Heart
              className={cn("h-5 w-5 text-error", favorite && "fill-current")}
              aria-hidden
            />
          }
          label={favorite ? t("favorite.remove") : t("favorite.add")}
          onClick={() => {
            setFavorite.mutate({ ...target, next: !favorite });
            onClose();
          }}
        />
        {canPlayOnPc(remote.host, file) && (
          <MenuRow
            icon={<MonitorPlay className="h-5 w-5 text-primary" aria-hidden />}
            label={t("phone.remote.playOn", { name: remote.hostName })}
            onClick={() => {
              remote.playOnPc({
                workspaceId: file.workspaceId,
                fileId: file.id,
              });
              onClose();
            }}
          />
        )}
        <RatingStars
          value={file.rating}
          size={24}
          starClassName="flex h-11 w-11 items-center justify-center"
          onChange={(rating) => {
            setRating.mutate({ ...target, rating });
            onClose();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

function MenuRow({
  icon,
  label,
  disabled,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex min-h-11 items-center gap-3 rounded-[10px] px-3 text-left text-[15px]"
    >
      {icon}
      {label}
    </button>
  );
}

import { Download, Heart } from "lucide-react";
import type { ReactNode } from "react";
import type { FileDetail } from "@/ipc/types";
import { useI18n } from "@/i18n/I18nProvider";
import { downloadSrcOf } from "@/lib/mediaSrc";
import { dirOf, fileNameOf } from "@/lib/relPath";
import { formatDuration, formatSize } from "@/lib/format";
import { Panel } from "./Frame";

export function FileInfo({
  file,
  actions,
  children,
}: {
  file: FileDetail;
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
            aria-label={t("rating.value", { n: file.rating })}
            className="text-base text-warn"
          >
            {"★".repeat(file.rating)}
            {"☆".repeat(Math.max(0, 5 - file.rating))}
          </span>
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

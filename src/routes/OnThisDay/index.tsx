// On this day (#694). /on-this-day. The files captured on today's month and
// day in earlier years, across every workspace, a section per year with the
// newest first; the days around it when today's date has nothing. Overlays the
// list as a modal. A file opens in the detail view, and closing that comes
// back here (`from=on-this-day`, see useCloseTarget).
import { useCallback, useId } from "react";
import { Link, useNavigate } from "react-router";
import { CalendarHeart, Maximize2, Minimize2, X } from "lucide-react";
import { useAppStatus } from "@/hooks/useAppStatus";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { useOnThisDay } from "@/hooks/useOnThisDay";
import { useWorkspaceLabels } from "@/hooks/useWorkspaceLabels";
import type { ModalSize } from "@/routes/MediaDetail/MediaModal";
import { HistoryModal } from "@/routes/History/HistoryModal";
import { visibleWorkspaceLabels } from "@/lib/remote";
import { fileHref } from "@/lib/fileHref";
import { formatDate } from "@/lib/dates";
import { fileNameOf } from "@/lib/relPath";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { MediaThumbnail } from "@/components/MediaThumbnail";
import { LoadError } from "@/components/LoadError";
import { useI18n } from "@/i18n/I18nProvider";
import { ON_THIS_DAY_FROM } from "./utils";

const MODAL_SIZE_KEY = "meguri.onThisDay.modalSize";

export default function OnThisDay() {
  const { t, lang } = useI18n();
  const titleId = useId();
  const navigate = useNavigate();
  const onClose = useCallback(() => {
    void navigate("/");
  }, [navigate]);
  const [modalSize, setModalSize] = useLocalStorage<ModalSize>(
    MODAL_SIZE_KEY,
    "large",
    (raw) => (raw === "small" ? "small" : "large"),
  );
  const toggleModalSize = useCallback(
    () => setModalSize((prev) => (prev === "small" ? "large" : "small")),
    [setModalSize],
  );
  const isSmall = modalSize === "small";
  const toggleLabel = isSmall
    ? t("media.modalMaximize")
    : t("media.modalMinimize");

  const status = useAppStatus();
  const ready = status.data?.ready ?? false;
  const mediaBase = status.data?.mediaBase ?? "";
  const wsLabels = visibleWorkspaceLabels(useWorkspaceLabels());
  const onThisDay = useOnThisDay();
  const years = onThisDay.data?.years ?? [];
  const spread = onThisDay.data?.spread ?? 0;
  const thisYear = new Date().getFullYear();

  return (
    <HistoryModal onClose={onClose} size={modalSize} titleId={titleId}>
      <header className="flex items-center gap-2 border-b border-border bg-bg px-3 py-2.5">
        <CalendarHeart className="size-4 text-primary" />
        <span id={titleId} className="text-sm font-medium text-fg">
          {t("onThisDay.title")}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="ghost"
            size="compact"
            onClick={toggleModalSize}
            aria-label={toggleLabel}
            aria-pressed={isSmall}
            title={toggleLabel}
          >
            {isSmall ? <Maximize2 /> : <Minimize2 />}
          </Button>
          <Button
            variant="ghost"
            size="compact"
            onClick={onClose}
            title={`${t("common.close")} (Esc)`}
          >
            <X />
          </Button>
        </div>
      </header>

      {!ready || onThisDay.isLoading ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3 p-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="aspect-video w-full rounded-card" />
          ))}
        </div>
      ) : onThisDay.isError && !onThisDay.data ? (
        <LoadError
          message={t("onThisDay.loadFailed")}
          onRetry={() => void onThisDay.refetch()}
          retrying={onThisDay.isFetching}
        />
      ) : years.length === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 text-center text-muted">
          <CalendarHeart className="size-10 opacity-50" />
          <p>{t("onThisDay.empty")}</p>
        </div>
      ) : (
        // Capped per year (ON_THIS_DAY_MAX_PER_YEAR), so not virtualized.
        <ScrollArea className="page-scroll min-h-0 flex-1">
          {spread > 0 && (
            <p className="px-4 pt-3 text-xs text-muted">
              {t("onThisDay.widened", { count: spread })}
            </p>
          )}
          {years.map(({ year, total, files }) => (
            <section key={year} aria-labelledby={`${titleId}-${year}`}>
              <h2
                id={`${titleId}-${year}`}
                className="flex items-baseline gap-2 px-4 pt-4 text-sm font-semibold text-fg"
              >
                {t("onThisDay.yearsAgo", { count: thisYear - year })}
                <span className="text-xs font-normal tabular-nums text-muted">
                  {year}
                </span>
              </h2>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3 p-4">
                {files.map((file) => {
                  const wsLabel = wsLabels.get(file.workspaceId);
                  return (
                    <li
                      key={`${file.workspaceId}:${file.id}`}
                      className="overflow-hidden rounded-card border border-border bg-surface transition-colors hover:border-border-strong"
                    >
                      <Link
                        to={fileHref(file.id, file.workspaceId, {
                          from: ON_THIS_DAY_FROM,
                        })}
                        className="block outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
                      >
                        <span className="relative block aspect-video overflow-hidden bg-overlay text-muted">
                          <MediaThumbnail file={file} mediaBase={mediaBase} />
                        </span>
                        <span className="block px-2 py-1.5">
                          <span
                            className="block truncate text-sm text-fg"
                            title={file.relPath}
                          >
                            {fileNameOf(file.relPath)}
                          </span>
                          <span className="flex gap-2 text-xs text-muted">
                            {file.capturedAt != null && (
                              <span className="shrink-0 tabular-nums">
                                {formatDate(
                                  new Date(file.capturedAt * 1000),
                                  lang,
                                )}
                              </span>
                            )}
                            {wsLabel && (
                              <span className="truncate">{wsLabel}</span>
                            )}
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {total > files.length && (
                <p className="px-4 pb-2 text-xs text-muted">
                  {t("onThisDay.more", { count: total - files.length })}
                </p>
              )}
            </section>
          ))}
        </ScrollArea>
      )}
    </HistoryModal>
  );
}

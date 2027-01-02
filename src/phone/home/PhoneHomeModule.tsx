// One module of Home on a phone: the desktop's (src/home/HomeModule.tsx) query,
// view and sizes, with cards and controls for a finger.
import { useId, type CSSProperties } from "react";
import { ChevronRight, RefreshCw } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { detailLine } from "@/home/detailLine";
import { HEADER_HEIGHT, boxHeight, outerHeight } from "@/home/metrics";
import type { HomeModuleSpec, HomeQueryId } from "@/home/modules";
import { homeQueryOf } from "@/home/useHomeQuery";
import type { RemoteHome } from "@shared/ipc/schema";
import { useModuleFiles } from "@/home/useModuleFiles";
import { HOME_VIEWS } from "@/home/views";
import type { WatchLaterMembership } from "@/hooks/useWatchLater";
import { useI18n } from "@/i18n/I18nProvider";
import type { FileRow } from "@/ipc/types";
import { cn } from "@/lib/utils";
import { PhoneHomeCard } from "./PhoneHomeCard";

// A finger's 44 px in a lower header: it reaches up into the padding.
const ACTION = "-mt-2 flex h-11 items-center text-sm text-muted";

export function PhoneHomeModule({
  spec,
  width,
  style,
  home,
  watchLater,
  onOpen,
  onSeeAll,
  onMenu,
}: {
  spec: HomeModuleSpec;
  /** The view's box, in pixels. */
  width: number;
  /** Its place, on a grid. */
  style?: CSSProperties;
  home: RemoteHome;
  watchLater: WatchLaterMembership;
  onOpen: (file: FileRow, files: FileRow[], query: HomeQueryId) => void;
  onSeeAll: (query: HomeQueryId) => void;
  onMenu: (file: FileRow) => void;
}) {
  const { t, lang } = useI18n();
  const titleId = useId();
  const { query } = spec;
  const { title, filter, missing } = homeQueryOf(query, home.collections, t);
  const { files, loading, error, reload, reloading } = useModuleFiles(
    query,
    filter,
    home.unreadable,
  );
  const View = HOME_VIEWS[spec.view];
  const height = boxHeight(spec.h);

  return (
    <section
      data-slot="home-module"
      data-query={query}
      data-view={spec.view}
      aria-labelledby={titleId}
      className="flex min-w-0 shrink-0 flex-col rounded-window bg-fg/5 p-3 text-fg"
      style={{ ...style, height: outerHeight(spec.h) }}
    >
      <div
        data-slot="home-module-header"
        className="flex shrink-0 items-start gap-1"
        style={{ height: HEADER_HEIGHT }}
      >
        <h2
          id={titleId}
          data-slot="home-module-title"
          className="min-w-0 truncate text-base leading-7 font-semibold text-bright-fg"
        >
          {title}
        </h2>
        {filter ? (
          <button
            type="button"
            onClick={() => onSeeAll(query)}
            className={cn(ACTION, "-mr-2 ml-auto shrink-0 gap-1 px-2")}
          >
            {t("home.seeAll")}
            <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
        ) : missing ? null : (
          <button
            type="button"
            onClick={reload}
            disabled={reloading}
            aria-label={t("home.refreshSuggestions")}
            className={cn(ACTION, "-mr-2 ml-auto w-11 shrink-0 justify-center")}
          >
            <RefreshCw
              className={cn("h-5 w-5", reloading && "animate-spin")}
              aria-hidden
            />
          </button>
        )}
      </div>
      <div data-slot="home-module-body" className="min-h-0" style={{ height }}>
        {files.length > 0 ? (
          <View
            files={files}
            width={width}
            height={height}
            renderCard={(file, variant) => (
              <PhoneHomeCard
                file={file}
                detail={detailLine(query, file, t, lang)}
                variant={variant}
                queued={watchLater.has(file.workspaceId, file.id)}
                onOpen={() => onOpen(file, files, query)}
                onMenu={() => onMenu(file)}
              />
            )}
          />
        ) : loading ? (
          <Skeleton
            data-slot="home-module-loading"
            className="h-full rounded-card"
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 rounded-card border border-dashed border-border text-sm text-muted">
            {error ? (
              <>
                <p role="alert">{t("home.moduleFailed")}</p>
                <button
                  type="button"
                  onClick={reload}
                  disabled={reloading}
                  className="min-h-11 rounded-xl bg-surface px-4 font-semibold text-primary"
                >
                  {t("phone.retry")}
                </button>
              </>
            ) : (
              <p className="text-center">
                {t(missing ? "home.savedSearchGone" : "home.moduleEmpty")}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

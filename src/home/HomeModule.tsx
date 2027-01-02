// One module of Home: a query's files in a view, under a heading.
import {
  useId,
  useState,
  type CSSProperties,
  type SyntheticEvent,
} from "react";
import { ChevronRight, RefreshCw } from "lucide-react";
import { FileContextMenu } from "@/components/FileContextMenu";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { WatchLaterMembership } from "@/hooks/useWatchLater";
import { useI18n } from "@/i18n/I18nProvider";
import type { FileRow, SearchQuery } from "@/ipc/types";
import { mediaSortId } from "@/lib/mediaSortId";
import { cn } from "@/lib/utils";
import { markShown } from "@/routes/Discover/utils";
import { detailLine } from "./detailLine";
import { HomeCard } from "./HomeCard";
import { HEADER_HEIGHT } from "./metrics";
import { ModuleEditHeader, type ModuleEdit } from "./ModuleEditHeader";
import type { HomeModuleSpec } from "./modules";
import { useHomeQuery } from "./useHomeQuery";
import { useModuleFiles } from "./useModuleFiles";
import { HOME_VIEWS } from "./views";

interface Props {
  spec: HomeModuleSpec;
  /** The first on Home, which its tour points at. */
  first?: boolean;
  /** The view's box, in pixels. */
  width: number;
  height: number;
  /** Its height, where no grid gives it one. */
  style?: CSSProperties;
  mediaBase: string;
  active: boolean;
  watchLater: WatchLaterMembership;
  /** To all of what the module lists: null for Discovery. */
  onSeeAll: (conditions: SearchQuery | null, files: FileRow[]) => void;
  onTouch: (file: FileRow, files: FileRow[]) => void;
  onRemove: () => void;
  /** While Home is being edited. */
  edit?: ModuleEdit;
}

export function HomeModule({
  spec,
  first,
  width,
  height,
  style,
  mediaBase,
  active,
  watchLater,
  onSeeAll,
  onTouch,
  onRemove,
  edit,
}: Props) {
  const { t, lang } = useI18n();
  const titleId = useId();
  const { query } = spec;
  const { title, filter, missing } = useHomeQuery(query);
  const { files, loading, error, reload, reloading } = useModuleFiles(
    query,
    filter,
  );
  const suggested = query === "suggestions";
  const View = HOME_VIEWS[spec.view];

  // The module is one tab stop: the file in use, or else the first. A file in
  // use is forgotten as the box changes, which may leave it no room.
  const [used, setUsed] = useState<{ key: string; width: number } | null>(null);
  const inUse =
    used?.width === width && files.some((f) => mediaSortId(f) === used.key)
      ? used.key
      : null;
  const tabStop = inUse ?? (files[0] && mediaSortId(files[0]));

  const fileOf = (e: SyntheticEvent): FileRow | undefined => {
    const card = (e.target as Element).closest("[data-file-key]");
    const key = card?.getAttribute("data-file-key");
    return key ? files.find((f) => mediaSortId(f) === key) : undefined;
  };
  const touch = (e: SyntheticEvent) => {
    // The card's own buttons open nothing.
    if ((e.target as Element).closest("button")) return;
    const file = fileOf(e);
    if (file) onTouch(file, files);
  };

  return (
    <section
      data-slot="home-module"
      data-tour={first ? "home-module" : undefined}
      data-query={query}
      data-view={spec.view}
      aria-labelledby={titleId}
      style={style}
      // A tint of the text color, so that it stands apart from the page in every
      // theme, and the cards from it.
      className="flex h-full min-w-0 flex-col rounded-window bg-fg/5 p-3"
    >
      <div
        data-slot="home-module-header"
        className="flex shrink-0 items-start gap-1"
        style={{ height: HEADER_HEIGHT }}
      >
        <h2
          id={titleId}
          data-slot="home-module-title"
          className={
            edit
              ? "sr-only"
              : "truncate text-base font-semibold leading-7 text-bright-fg"
          }
        >
          {title}
        </h2>
        {edit ? (
          <ModuleEditHeader
            spec={spec}
            title={title}
            edit={edit}
            onRemove={onRemove}
          />
        ) : (
          <>
            {suggested && (
              <Button
                variant="ghost"
                size="compact"
                className="w-7 px-0 text-muted"
                title={t("home.refreshSuggestions")}
                aria-label={t("home.refreshSuggestions")}
                data-tour="home-refresh"
                onClick={reload}
                disabled={reloading}
              >
                <RefreshCw className={cn(reloading && "animate-spin")} />
              </Button>
            )}
            {(suggested || filter) && (
              <Button
                variant="ghost"
                size="compact"
                // Its text, not its padding, ends where the module does.
                className="-mr-2 ml-auto gap-1 text-muted"
                onClick={() => onSeeAll(filter, files)}
                // Discovery would open on nothing.
                disabled={suggested && files.length === 0}
              >
                {t(suggested ? "home.openInDiscovery" : "home.seeAll")}
                <ChevronRight />
              </Button>
            )}
          </>
        )}
      </div>
      <div
        data-slot="home-module-body"
        className={cn("min-h-0", edit && "opacity-60")}
        // Arranging must not open a file.
        inert={edit !== undefined}
        style={{ height }}
        onPointerDownCapture={touch}
        onKeyDownCapture={touch}
        onFocus={(e) => {
          const file = fileOf(e);
          if (file) setUsed({ key: mediaSortId(file), width });
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setUsed(null);
        }}
      >
        {files.length > 0 ? (
          <FileContextMenu
            items={files}
            mediaBase={mediaBase}
            // A file can be in several modules: the menu key is for the card
            // in use.
            active={active && inUse !== null}
          >
            <View
              files={files}
              width={width}
              height={height}
              renderCard={(file, variant) => (
                <HomeCard
                  file={file}
                  mediaBase={mediaBase}
                  detail={detailLine(query, file, t, lang)}
                  variant={variant}
                  tabIndex={mediaSortId(file) === tabStop ? 0 : -1}
                  active={active}
                  watchLater={watchLater}
                  onShown={suggested ? markShown : undefined}
                />
              )}
            />
          </FileContextMenu>
        ) : loading ? (
          <div data-slot="home-module-loading" className="flex h-full gap-3">
            {Array.from(
              { length: Math.max(1, Math.round(width / 300)) },
              (_, i) => (
                <Skeleton key={i} className="h-full flex-1 rounded-card" />
              ),
            )}
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 rounded-card border border-dashed border-border text-sm text-muted">
            {error ? (
              <>
                <p role="alert">{t("home.moduleFailed")}</p>
                <Button
                  variant="outline"
                  size="compact"
                  onClick={reload}
                  disabled={reloading}
                >
                  {t("common.retry")}
                </Button>
              </>
            ) : (
              <>
                <p>
                  {t(missing ? "home.savedSearchGone" : "home.moduleEmpty")}
                </p>
                {missing && (
                  <Button variant="outline" size="compact" onClick={onRemove}>
                    {t("home.removeModule")}
                  </Button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

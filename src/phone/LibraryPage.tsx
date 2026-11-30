import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { useFilesSearch } from "@/hooks/useFilesSearch";
import { hasThumbFile, thumbUrl } from "@/lib/thumbUrl";
import { formatDuration } from "@/lib/format";
import { hasTimeline, kindIcon } from "@/lib/mediaKind";
import { ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { FilterBar, NO_FILTERS, ViewToggle, toSearchQuery } from "./FilterBar";
import type { LibraryFilters } from "./FilterBar";
import { Panel, PhoneFrame, THIN_SCROLL } from "./Frame";
import { useViewMode } from "./viewMode";
import { Loading, LoadFailed } from "./WorkspacePicker";

interface Props {
  workspaceId: string;
  label: string;
  onOpen: (fileId: number) => void;
  /** Given only when more than one workspace is shared. */
  onSwitchWorkspace?: () => void;
}

const SEARCH_DEBOUNCE_MS = 250;

export function LibraryPage({
  workspaceId,
  label,
  onOpen,
  onSwitchWorkspace,
}: Props) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  // Not per keystroke (nor per IME intermediate string): each change is a
  // round trip and a query on the host.
  useEffect(() => {
    const timer = setTimeout(() => setQ(text), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  const [filters, setFilters] = useState<LibraryFilters>(NO_FILTERS);
  const [view, setView] = useViewMode();
  const filter = toSearchQuery(q, filters);
  const search = useFilesSearch(
    workspaceId,
    filter,
    true,
    undefined,
    true,
    // The phone never pages backwards, so the cache keeps every page.
    null,
  );
  const files = search.data?.pages.flatMap((p) => p.items) ?? [];

  // Not while the previous text's rows stand in for the new one's: their
  // pages belong to the other query (see useFilesSearch).
  const canPage =
    search.hasNextPage &&
    !search.isFetchingNextPage &&
    !search.isPlaceholderData;
  const fetchNext = search.fetchNextPage;
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = end.current;
    if (!el || !canPage || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) void fetchNext();
    });
    io.observe(el);
    return () => io.disconnect();
  }, [canPage, fetchNext, files.length]);

  const open = (id: number) => {
    history.pushState({ f: id }, "", `?f=${id}`);
    onOpen(id);
  };

  return (
    <PhoneFrame>
      <Panel className="flex shrink-0 flex-col gap-3 p-3" as="div">
        <header className="flex items-center justify-between gap-2">
          {onSwitchWorkspace ? (
            <button
              type="button"
              onClick={onSwitchWorkspace}
              aria-label={t("phone.switchWorkspace")}
              className="flex min-h-11 min-w-0 items-center gap-1 text-left text-lg font-semibold"
            >
              <span className="truncate">{label}</span>
              <ChevronDown
                className="h-4 w-4 shrink-0 text-muted"
                aria-hidden
              />
            </button>
          ) : (
            <h1 className="truncate text-lg font-semibold">{label}</h1>
          )}
          <ViewToggle value={view} onChange={setView} />
        </header>
        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("phone.searchPlaceholder")}
            aria-label={t("phone.search")}
            className="min-h-11 w-full rounded-xl bg-surface pr-3 pl-9"
          />
        </div>
        <FilterBar value={filters} onChange={setFilters} />
      </Panel>

      <Panel
        as="main"
        className={cn("min-h-0 flex-1 overflow-y-auto p-1", THIN_SCROLL)}
      >
        {search.isError ? (
          <LoadFailed onRetry={() => void search.refetch()} />
        ) : search.isPending ? (
          <Loading />
        ) : search.isSuccess && files.length === 0 ? (
          <p className="p-4 text-center text-muted">{t("phone.noResults")}</p>
        ) : (
          <div className="grid grid-cols-3 gap-1">
            {files.map((f) => {
              const Icon = kindIcon(f.kind);
              const src = hasThumbFile(f)
                ? thumbUrl(location.origin, workspaceId, f.id)
                : null;
              const name = f.relPath.split("/").pop() ?? f.relPath;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => open(f.id)}
                  aria-label={src ? undefined : name}
                  className="relative aspect-square overflow-hidden bg-primary/5"
                >
                  {src ? (
                    <img
                      src={src}
                      alt={name}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Icon className="m-auto h-8 w-8 text-muted" aria-hidden />
                  )}
                  {hasTimeline(f.kind) && f.duration ? (
                    <span className="absolute right-1 bottom-1 rounded bg-black/70 px-1 text-xs text-white">
                      {formatDuration(f.duration)}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
        <div ref={end} className="h-px" />
      </Panel>
    </PhoneFrame>
  );
}

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/i18n/I18nProvider";
import { useFilesSearch } from "@/hooks/useFilesSearch";
import { hasThumbFile, thumbUrl } from "@/lib/thumbUrl";
import { formatDuration } from "@/lib/format";
import { MEDIA_KINDS, hasTimeline, kindIcon, kindLabel } from "@/lib/mediaKind";
import type { SearchQuery } from "@/ipc/types";
import { cn } from "@/lib/utils";
import { Loading, LoadFailed } from "./WorkspacePicker";

interface Props {
  workspaceId: string;
  label: string;
  onOpen: (fileId: number) => void;
  /** Given only when more than one workspace is shared. */
  onSwitchWorkspace?: () => void;
}

const SEARCH_DEBOUNCE_MS = 250;

const chip = "min-h-11 shrink-0 rounded-full border border-border px-4 text-sm";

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
  const [kind, setKind] = useState<string | null>(null);
  const filter: SearchQuery = {
    q: q || undefined,
    kinds: kind ? [kind] : undefined,
  };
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
    <div className="flex flex-col gap-3 p-3">
      <header className="flex flex-col gap-3">
        {onSwitchWorkspace ? (
          <button
            type="button"
            onClick={onSwitchWorkspace}
            aria-label={t("phone.switchWorkspace")}
            className="min-h-11 self-start text-left text-lg font-semibold"
          >
            {label}
          </button>
        ) : (
          <h1 className="text-lg font-semibold">{label}</h1>
        )}
        <input
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("phone.searchPlaceholder")}
          aria-label={t("phone.search")}
          className="min-h-11 rounded border border-border bg-transparent px-3"
        />
        <div
          role="group"
          aria-label={t("filter.kindFilter")}
          className="flex gap-2 overflow-x-auto"
        >
          <button
            type="button"
            aria-pressed={kind === null}
            onClick={() => setKind(null)}
            className={cn(chip, kind === null && "bg-primary/15 font-medium")}
          >
            {t("filter.all")}
          </button>
          {MEDIA_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={cn(chip, kind === k && "bg-primary/15 font-medium")}
            >
              {kindLabel(t, k)}
            </button>
          ))}
        </div>
      </header>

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
    </div>
  );
}

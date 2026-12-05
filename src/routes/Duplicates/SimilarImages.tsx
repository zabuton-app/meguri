// The duplicates view's "Similar images" mode (#695): groups of photos that
// look almost the same — resized, re-saved in another format or quality, or
// lightly edited — found by their perceptual hashes. The group list on the
// left, the selected group's photos on the right, where any two of them open
// in the image comparison.
import { memo, useState } from "react";
import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Check, Columns2, Images, Play } from "lucide-react";
import { MAX_SIMILAR_GROUPS } from "@shared/duplicates";
import { api } from "@/ipc/client";
import type { FileRow, SimilarImageGroup } from "@/ipc/types";
import { fileHref } from "@/lib/fileHref";
import { formatSize } from "@/lib/format";
import { fileNameOf } from "@/lib/relPath";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MediaThumbnail } from "@/components/MediaThumbnail";
import { useI18n } from "@/i18n/I18nProvider";

const refOf = (file: FileRow) => `${file.workspaceId}:${file.id}`;
const groupKey = (group: SimilarImageGroup) => refOf(group.files[0]);

interface Props {
  ready: boolean;
  wsId: string;
  mediaBase: string;
  /** Workspace labels by ID; null when only one workspace exists. */
  wsLabels: Map<string, string> | null;
  listClassName: string;
  onCompare: (rows: readonly [FileRow, FileRow]) => void;
}

export function SimilarImages({
  ready,
  wsId,
  mediaBase,
  wsLabels,
  listClassName,
  onCompare,
}: Props) {
  const { t } = useI18n();
  const similar = useQuery({
    queryKey: ["similar_images_list", wsId],
    queryFn: api.similarImagesList,
    enabled: ready,
  });
  const groups = similar.data?.groups ?? [];
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  // As in the exact mode: a group gone after a rescan falls back to the first.
  const selected =
    groups.find((g) => groupKey(g) === selectedKey) ?? groups[0] ?? null;

  if (ready && similar.isLoading) {
    return (
      <div className="flex flex-col gap-2 p-4">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-14 w-full rounded-card" />
        ))}
      </div>
    );
  }
  if (similar.isError && !similar.data) {
    return (
      <div
        role="alert"
        className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 text-center text-muted"
      >
        <p>{t("duplicates.similar.loadFailed")}</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void similar.refetch()}
          disabled={similar.isFetching}
        >
          {t("duplicates.retry")}
        </Button>
      </div>
    );
  }
  if (groups.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 text-center text-muted">
        <Images className="size-10 opacity-50" />
        <p>{t("duplicates.similar.empty")}</p>
        <p className="text-xs">{t("duplicates.similar.emptyHint")}</p>
      </div>
    );
  }

  return (
    <>
      {similar.data?.truncated && (
        <p className="border-b border-border px-4 py-1.5 text-xs text-muted">
          {t("duplicates.truncated", { max: MAX_SIMILAR_GROUPS })}
        </p>
      )}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside
          className={cn("flex min-h-0 flex-col border-border", listClassName)}
          aria-label={t("duplicates.groupList")}
        >
          <p className="border-b border-border px-3 py-2 text-xs text-muted tabular-nums">
            {t("duplicates.groupCount", { count: groups.length })} ·{" "}
            {t("duplicates.fileCount", { count: similar.data?.fileCount ?? 0 })}
          </p>
          <ul className="page-scroll flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2">
            {groups.map((g) => {
              const key = groupKey(g);
              const current = selected !== null && key === groupKey(selected);
              return (
                // content-visibility, as the exact mode's list: up to
                // MAX_SIMILAR_GROUPS rows.
                <li
                  key={key}
                  className="[content-visibility:auto] [contain-intrinsic-size:auto_3.875rem]"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedKey(key)}
                    aria-current={current ? "true" : undefined}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-card border p-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                      current
                        ? "border-primary bg-surface"
                        : "border-transparent hover:bg-fg/10",
                    )}
                  >
                    <span className="relative aspect-video w-20 shrink-0 overflow-hidden rounded-item bg-surface">
                      <MediaThumbnail
                        file={g.files[0]}
                        mediaBase={mediaBase}
                        version={0}
                        fallbackIconSize="size-5"
                      />
                      <span className="absolute right-1 bottom-1 rounded-item bg-bg/85 px-1 text-2xs font-semibold text-bright-fg tabular-nums">
                        ×{g.files.length}
                      </span>
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm text-bright-fg">
                      {fileNameOf(g.files[0].relPath)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>
        {selected && (
          <SimilarGroupDetail
            key={groupKey(selected)}
            group={selected}
            mediaBase={mediaBase}
            wsLabels={wsLabels}
            onCompare={onCompare}
          />
        )}
      </div>
    </>
  );
}

const SimilarGroupDetail = memo(function SimilarGroupDetail({
  group,
  mediaBase,
  wsLabels,
  onCompare,
}: {
  group: SimilarImageGroup;
  mediaBase: string;
  wsLabels: Map<string, string> | null;
  onCompare: (rows: readonly [FileRow, FileRow]) => void;
}) {
  const { t } = useI18n();
  // The two photos to compare, in the order picked; the first two to begin
  // with, so a pair opens with one click. Picking a third lets go of the
  // earliest.
  const [picked, setPicked] = useState<string[]>(() =>
    group.files.slice(0, 2).map(refOf),
  );
  const toggle = (ref: string) =>
    setPicked((prev) =>
      prev.includes(ref)
        ? prev.filter((r) => r !== ref)
        : [...prev, ref].slice(-2),
    );
  const pair = picked
    .map((ref) => group.files.find((f) => refOf(f) === ref))
    .filter((f): f is FileRow => !!f);

  return (
    <section
      aria-label={t("duplicates.groupDetail")}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
        <div className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
          <h2 className="text-base font-semibold break-all text-bright-fg select-text">
            {fileNameOf(group.files[0].relPath)}
          </h2>
          <p className="text-xs text-muted">
            {t("duplicates.similar.pickHint")}
          </p>
        </div>
        <Button
          size="compact"
          disabled={pair.length !== 2}
          onClick={() => {
            if (pair.length === 2) onCompare([pair[0], pair[1]]);
          }}
        >
          <Columns2 />
          {t("duplicates.similar.compare")}
        </Button>
      </div>

      <ol className="page-scroll grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3 overflow-y-auto p-3">
        {group.files.map((file) => {
          const ref = refOf(file);
          const on = picked.includes(ref);
          const wsLabel = wsLabels?.get(file.workspaceId);
          const name = fileNameOf(file.relPath);
          return (
            <li
              key={ref}
              className={cn(
                "flex flex-col gap-1.5 rounded-card border bg-surface/60 p-2",
                on ? "border-primary" : "border-border",
              )}
            >
              <button
                type="button"
                onClick={() => toggle(ref)}
                aria-pressed={on}
                aria-label={t("duplicates.similar.pick", { name })}
                className="relative aspect-video w-full overflow-hidden rounded-item bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <MediaThumbnail
                  file={file}
                  mediaBase={mediaBase}
                  version={0}
                  fit="contain"
                  fallbackIconSize="size-6"
                />
                <span
                  aria-hidden
                  className={cn(
                    "absolute top-1 left-1 flex size-5 items-center justify-center rounded-item border",
                    on
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-bg/85",
                  )}
                >
                  {on && <Check className="size-3.5" />}
                </span>
              </button>
              <p
                className="font-mono text-xs leading-snug break-all text-fg select-text"
                title={file.relPath}
              >
                {file.relPath}
              </p>
              <p className="flex flex-wrap gap-x-2 text-xs text-muted tabular-nums">
                {file.width && file.height ? (
                  <span>
                    {file.width}×{file.height}
                  </span>
                ) : null}
                <span>{formatSize(file.size, "0 B")}</span>
                {wsLabel && (
                  <span className="rounded-full bg-overlay px-2 text-fg">
                    {wsLabel}
                  </span>
                )}
              </p>
              <Button
                asChild
                variant="ghost"
                size="compact"
                className="self-start"
              >
                <Link
                  to={fileHref(file.id, file.workspaceId, { autoplay: false })}
                >
                  <Play />
                  {t("duplicates.open")}
                </Link>
              </Button>
            </li>
          );
        })}
      </ol>
    </section>
  );
});

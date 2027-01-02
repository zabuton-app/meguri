// Tag management. /tags. Lists every tag in the current scope with its file count
// and origin, and lets the user rename, merge and delete the ones they created.
// A second view draws the same catalog as a cloud, sized by use.
// Overlays the library as a modal, like /duplicates and /history.
import { useCallback, useId, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ChevronDown,
  ChevronRight,
  Lock,
  Maximize2,
  Minimize2,
  Tags as TagsIcon,
  X,
} from "lucide-react";
import { MAX_TAG_LIST, tagSearchToken } from "@shared/tags";
import type { TagRef, TagSummary } from "@/ipc/types";
import { api } from "@/ipc/client";
import { useAppStatus } from "@/hooks/useAppStatus";
import { useReadOnly } from "@/hooks/useReadOnly";
import { useLocalStorage } from "@/hooks/useLocalStorage";
import { useConfirm } from "@/components/ConfirmDialog";
import type { ModalSize } from "@/routes/MediaDetail/MediaModal";
import { HistoryModal } from "@/routes/History/HistoryModal";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { SegmentedControl } from "@/components/SegmentedControl";
import { LoadError } from "@/components/LoadError";
import { invalidateTagCatalog } from "@/lib/queryCache";
import { applyTagFilter } from "@/lib/ui-events";
import { tagHumanLabel, tagNamespaceLabel } from "@/lib/tagLabel";
import { useI18n } from "@/i18n/I18nProvider";
import { TourButton } from "@/tour/TourButton";
import { TagRow } from "./TagRow";
import { TagCloud } from "./TagCloud";
import { TagRenameDialog } from "./TagRenameDialog";
import { TagMergeDialog } from "./TagMergeDialog";
import {
  filterTags,
  groupTagsByNamespace,
  isTagSort,
  isTagView,
  sortTags,
  type TagSort,
  type TagView,
} from "./utils";

const MODAL_SIZE_KEY = "meguri.tags.modalSize";
const SORT_KEY = "meguri.tags.sort";
const VIEW_KEY = "meguri.tags.view";
const CLOUD_INCLUDE_AUTO_KEY = "meguri.tags.cloudIncludeAuto";

const refOf = (tag: TagSummary): TagRef => ({
  namespace: tag.namespace,
  name: tag.name,
});

export default function Tags() {
  const { t } = useI18n();
  const titleId = useId();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const onClose = useCallback(() => {
    void navigate("/");
  }, [navigate]);

  const [modalSize, setModalSize] = useLocalStorage<ModalSize>(
    MODAL_SIZE_KEY,
    "small",
    (raw) => (raw === "large" ? "large" : "small"),
  );
  const toggleModalSize = useCallback(
    () => setModalSize((prev) => (prev === "small" ? "large" : "small")),
    [setModalSize],
  );
  const [sort, setSort] = useLocalStorage<TagSort>(SORT_KEY, "count", (raw) =>
    isTagSort(raw) ? raw : "count",
  );
  const [view, setView] = useLocalStorage<TagView>(VIEW_KEY, "list", (raw) =>
    isTagView(raw) ? raw : "list",
  );
  // Off by default: every file carries a few generated tags, and in a cloud
  // they would drown the user's own.
  const [cloudIncludeAuto, setCloudIncludeAuto] = useLocalStorage<boolean>(
    CLOUD_INCLUDE_AUTO_KEY,
    false,
    (raw) => raw === "true",
  );

  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  // In-memory only: useLocalStorage stores primitives, and a collapsed-group set
  // is not worth a bespoke hook.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [renameTarget, setRenameTarget] = useState<TagSummary | null>(null);
  const [mergeOpen, setMergeOpen] = useState(false);

  const status = useAppStatus();
  const ready = status.data?.ready ?? false;
  const wsId = status.data?.workspaceId ?? "";
  // A paired PC's tags: listed and filtered by, never renamed, merged or
  // deleted from here.
  const readOnly = useReadOnly();

  const catalog = useQuery({
    queryKey: ["tags_list_all", wsId],
    queryFn: () => api.tagsListAll(),
    enabled: ready,
  });
  const all = useMemo(() => catalog.data?.tags ?? [], [catalog.data]);
  // Rename, merge and delete reach every workspace (the tags live in the
  // library they all share), so what a new name collides with and how many
  // files a delete touches are read from every workspace's catalog — the one
  // the search box completes from, under the same key.
  const libraryKey = useMemo(
    () => ["tags_list_all", "library", status.data?.workspaceId ?? null],
    [status.data?.workspaceId],
  );
  const libraryCatalog = useQuery({
    queryKey: libraryKey,
    queryFn: () => api.tagsListAll({ allWorkspaces: true }),
    // Read only for those edits.
    enabled: ready && !readOnly,
  });

  const label = useCallback(
    (tag: TagSummary) => tagHumanLabel(t, tag.namespace, tag.name),
    [t],
  );
  const filtered = useMemo(
    () => filterTags(all, search, label),
    [all, search, label],
  );
  const groups = useMemo(
    () => groupTagsByNamespace(sortTags(filtered, sort)),
    [filtered, sort],
  );
  // Sum of per-tag counts, i.e. assignments — a file with four generated tags
  // contributes four. The label says "assignments" for that reason; a true file
  // total would need another round trip for a number nobody asked for.
  const totalAssignments = useMemo(
    () => all.reduce((sum, tag) => sum + tag.fileCount, 0),
    [all],
  );
  const existingNames = useMemo(
    () =>
      new Set(
        [...all, ...(libraryCatalog.data?.tags ?? [])]
          .filter((tag) => !tag.pipelineOwned)
          .map((tag) => tag.name),
      ),
    [all, libraryCatalog.data],
  );
  const selectedTags = useMemo(
    () => all.filter((tag) => selected.has(tag.qualified)),
    [all, selected],
  );

  const afterMutation = useCallback(() => {
    setSelected(new Set());
    invalidateTagCatalog(qc);
  }, [qc]);

  const renameTag = useMutation({
    mutationFn: ({ from, to }: { from: TagRef; to: string }) =>
      api.tagRename(from, to),
    onSuccess: (res, vars) => {
      afterMutation();
      // main escalates to a merge when the target name already exists — which the
      // renderer cannot always predict, since its catalog may be truncated.
      toast.success(
        res.merged
          ? t("tags.merged", { count: 1 })
          : t("tags.renamed", { from: vars.from.name, to: vars.to }),
      );
    },
    meta: { reportsOwnError: true },
    onError: (error) =>
      toast.error(t("tags.renameFailed"), {
        description: error instanceof Error ? error.message : String(error),
      }),
  });
  const mergeTags = useMutation({
    mutationFn: ({ from, into }: { from: TagRef[]; into: TagRef }) =>
      api.tagMerge(from, into),
    onSuccess: (_res, vars) => {
      afterMutation();
      toast.success(t("tags.merged", { count: vars.from.length }));
    },
    meta: { reportsOwnError: true },
    onError: (error) =>
      toast.error(t("tags.mergeFailed"), {
        description: error instanceof Error ? error.message : String(error),
      }),
  });
  const deleteTags = useMutation({
    mutationFn: (refs: TagRef[]) => api.tagDelete(refs),
    onSuccess: () => {
      afterMutation();
      toast.success(t("tags.deleted"));
    },
    meta: { reportsOwnError: true },
    onError: (error) =>
      toast.error(t("tags.deleteFailed"), {
        description: error instanceof Error ? error.message : String(error),
      }),
  });

  const toggleSelect = useCallback((tag: TagSummary) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(tag.qualified)) next.delete(tag.qualified);
      else next.add(tag.qualified);
      return next;
    });
  }, []);

  const toggleGroup = useCallback((namespace: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(namespace)) next.delete(namespace);
      else next.add(namespace);
      return next;
    });
  }, []);

  const onFilterByTag = useCallback(
    (tag: TagSummary) => {
      applyTagFilter([tagSearchToken(tag.name, tag.namespace)]);
      void navigate("/");
    },
    [navigate],
  );

  // `mutate` is stable where the mutation result object is not: depending on
  // the object would hand every TagRow a new onDelete on each render.
  const deleteTagsMutate = deleteTags.mutate;
  const onDeleteOne = useCallback(
    async (tag: TagSummary) => {
      // Every workspace's count (see libraryKey); this view's stands in if
      // theirs cannot be read.
      const everywhere = await qc
        .ensureQueryData({
          queryKey: libraryKey,
          queryFn: () => api.tagsListAll({ allWorkspaces: true }),
        })
        .catch(() => null);
      const count =
        everywhere?.tags.find((x) => x.qualified === tag.qualified)
          ?.fileCount ?? tag.fileCount;
      const ok = await confirm({
        title: t("tags.delete"),
        message: t("tags.deleteConfirm", {
          name: tag.qualified,
          count,
        }),
        confirmText: t("tags.deleteAction"),
        destructive: true,
      });
      if (ok) deleteTagsMutate([refOf(tag)]);
    },
    [confirm, deleteTagsMutate, libraryKey, qc, t],
  );
  const onDeleteRow = useCallback(
    (tag: TagSummary) => void onDeleteOne(tag),
    [onDeleteOne],
  );

  const onDeleteSelected = useCallback(async () => {
    const ok = await confirm({
      title: t("tags.delete"),
      message: t("tags.deleteConfirmMany", { count: selectedTags.length }),
      confirmText: t("tags.deleteAction"),
      destructive: true,
    });
    if (ok) deleteTags.mutate(selectedTags.map(refOf));
  }, [confirm, deleteTags, selectedTags, t]);

  const onRenameConfirmed = useCallback(
    (tag: TagSummary, newName: string) =>
      renameTag.mutate({ from: refOf(tag), to: newName }),
    [renameTag],
  );

  const onRenameCollision = useCallback(
    async (tag: TagSummary, targetName: string) => {
      const ok = await confirm({
        title: t("tags.renameTitle"),
        message: t("tags.renameConflict", { name: targetName }),
        confirmText: t("tags.mergeAction"),
      });
      // As a rename, not a merge into `targetName`: main resolves the name in
      // each workspace, where the tag it means may be spelled otherwise.
      if (ok) renameTag.mutate({ from: refOf(tag), to: targetName });
    },
    [confirm, renameTag, t],
  );

  const mutating =
    renameTag.isPending || mergeTags.isPending || deleteTags.isPending;
  const loading = ready && catalog.isLoading;
  const isCloud = view === "cloud";
  const isSmall = modalSize === "small";
  const toggleLabel = isSmall
    ? t("media.modalMaximize")
    : t("media.modalMinimize");

  return (
    <HistoryModal onClose={onClose} size={modalSize} titleId={titleId}>
      <header className="flex flex-wrap items-center gap-2 border-b border-border bg-bg px-3 py-2.5">
        <TagsIcon className="size-4 text-primary" />
        <span id={titleId} className="text-sm font-medium text-fg">
          {t("tags.title")}
        </span>
        {all.length > 0 && (
          <span className="text-xs text-muted">
            {t("tags.summary", {
              tags: all.length,
              assignments: totalAssignments,
            })}
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          <TourButton
            screen="tags"
            className="flex h-7 items-center rounded-control px-2 text-fg transition hover:bg-fg/10 hover:text-bright-fg"
          />
          <div data-tour="tags-view">
            <SegmentedControl
              value={view}
              options={[
                { value: "list", label: t("tags.viewList") },
                { value: "cloud", label: t("tags.viewCloud") },
              ]}
              onChange={setView}
              label={t("tags.viewLabel")}
              slot="tags-view"
              className="[&>button]:h-7 [&>button]:px-2 [&>button]:text-xs"
            />
          </div>
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t("tags.searchPlaceholder")}
            aria-label={t("tags.searchPlaceholder")}
            data-tour="tags-search"
            className="h-7 w-40 text-xs"
          />
          {isCloud ? (
            <Button
              variant="ghost"
              size="compact"
              className="aria-pressed:bg-accent aria-pressed:text-accent-foreground"
              onClick={() => setCloudIncludeAuto((prev) => !prev)}
              aria-pressed={cloudIncludeAuto}
            >
              {t("tags.cloudIncludeAuto")}
            </Button>
          ) : (
            <ButtonGroup>
              <Button
                variant="ghost"
                size="compact"
                onClick={() => setSort("name")}
                aria-pressed={sort === "name"}
              >
                {t("tags.sortByName")}
              </Button>
              <Button
                variant="ghost"
                size="compact"
                onClick={() => setSort("count")}
                aria-pressed={sort === "count"}
              >
                {t("tags.sortByCount")}
              </Button>
            </ButtonGroup>
          )}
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
            aria-label={t("common.close")}
            title={`${t("common.close")} (Esc)`}
          >
            <X />
          </Button>
        </div>
      </header>

      {!isCloud && !readOnly && selectedTags.length > 0 && (
        <div className="flex items-center gap-2 border-b border-border bg-surface px-3 py-1.5">
          <span className="text-xs text-fg">
            {t("tags.selected", { count: selectedTags.length })}
          </span>
          <Button
            variant="outline"
            size="compact"
            disabled={selectedTags.length < 2 || mutating}
            onClick={() => setMergeOpen(true)}
          >
            {t("tags.merge")}
          </Button>
          <Button
            variant="outline"
            size="compact"
            disabled={mutating}
            onClick={() => void onDeleteSelected()}
          >
            {t("tags.delete")}
          </Button>
          <button
            type="button"
            className="ml-auto text-xs text-muted underline-offset-2 hover:text-fg hover:underline"
            onClick={() => setSelected(new Set())}
          >
            {t("tags.clearSelection")}
          </button>
        </div>
      )}

      {/* Loading, a failed load and "no tags at all" belong to the catalog, not to a view. */}
      {loading ? (
        <ScrollArea className="page-scroll min-h-0 flex-1">
          <div className="flex flex-col gap-2 p-4">
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-7 w-full rounded-card" />
            ))}
          </div>
        </ScrollArea>
      ) : catalog.isError && !catalog.data ? (
        <LoadError
          message={t("tags.loadFailed")}
          onRetry={() => void catalog.refetch()}
          retrying={catalog.isFetching}
        />
      ) : all.length === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 text-center text-muted">
          <TagsIcon className="size-10 opacity-50" />
          <p>{t("tags.empty")}</p>
          <p className="text-xs">{t("tags.emptyHint")}</p>
        </div>
      ) : isCloud ? (
        <TagCloud
          tags={filtered}
          includeAuto={cloudIncludeAuto}
          truncated={catalog.data?.truncated ?? false}
          onFilter={onFilterByTag}
        />
      ) : groups.length === 0 ? (
        <div className="flex min-h-0 flex-1 items-center justify-center text-center text-muted">
          <p>{t("tags.noMatch")}</p>
        </div>
      ) : (
        <ScrollArea className="page-scroll min-h-0 flex-1">
          <div className="flex flex-col gap-2 p-3">
            {catalog.data?.truncated && (
              <p className="px-1 text-xs text-muted">
                {t("tags.truncated", { max: MAX_TAG_LIST })}
              </p>
            )}
            {groups.map((group) => {
              const isCollapsed = collapsed.has(group.namespace);
              const pipelineOwned = group.namespace !== "";
              return (
                <section key={group.namespace || "manual"}>
                  <h3 className="sticky top-0 z-10 flex items-baseline gap-2 bg-bg px-1 py-1.5 text-xs font-semibold text-muted">
                    <button
                      type="button"
                      className="flex items-center gap-1 text-fg"
                      onClick={() => toggleGroup(group.namespace)}
                      aria-expanded={!isCollapsed}
                    >
                      {isCollapsed ? (
                        <ChevronRight className="size-3" />
                      ) : (
                        <ChevronDown className="size-3" />
                      )}
                      {pipelineOwned && <Lock className="size-3" />}
                      {pipelineOwned
                        ? tagNamespaceLabel(t, group.namespace)
                        : t("tags.groupManual")}
                    </button>
                    <span className="tabular-nums">{group.tags.length}</span>
                    {pipelineOwned && (
                      <span className="font-normal opacity-70">
                        {t("tags.readOnly")}
                      </span>
                    )}
                  </h3>
                  {pipelineOwned && !isCollapsed && (
                    <p className="px-1 pb-1 text-xs text-muted">
                      {t("tags.readOnlyHint")}
                    </p>
                  )}
                  {!isCollapsed && (
                    <ul className="flex flex-col">
                      {group.tags.map((tag) => (
                        <TagRow
                          key={tag.qualified}
                          tag={tag}
                          selected={selected.has(tag.qualified)}
                          busy={mutating}
                          onToggleSelect={toggleSelect}
                          onFilter={onFilterByTag}
                          onRename={setRenameTarget}
                          onDelete={onDeleteRow}
                          readOnly={readOnly}
                        />
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        </ScrollArea>
      )}

      <TagRenameDialog
        open={!!renameTarget}
        onOpenChange={(open) => {
          if (!open) setRenameTarget(null);
        }}
        tag={renameTarget}
        existingNames={existingNames}
        onRename={onRenameConfirmed}
        onMerge={(tag, targetName) => void onRenameCollision(tag, targetName)}
      />
      <TagMergeDialog
        open={mergeOpen}
        onOpenChange={setMergeOpen}
        tags={selectedTags}
        onMerge={(sources, into) =>
          mergeTags.mutate({ from: sources.map(refOf), into: refOf(into) })
        }
      />
    </HistoryModal>
  );
}

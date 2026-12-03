// The right-click menu on the files of a list view (grid, list, timeline),
// and on the folder cards of the folder view.
//
// One menu per view, not one per card: the view's cards are virtualized and
// memoized, and a menu root on each would add to every card's mount for a menu
// that is open on one card at a time. The trigger wraps the whole view and
// finds the card from the event (its `data-file-key`); the menu's contents,
// and the hooks they need, mount only while it is open.
//
// What it acts on follows the command menu: the selection when the clicked
// card is part of it, otherwise that one file. The actions come from
// useFileActions, which the command menu shares. A folder card's menu acts on
// that folder alone (FolderMenuBody), selected or not.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Check,
  CircleCheck,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  FolderX,
  Heart,
  ImageDown,
  Info,
  Play,
  Star,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { useSelection } from "@/components/SelectionContext";
import { useFileDownload } from "@/hooks/useFileDownload";
import { useActivateFile } from "@/audio/useActivateFile";
import { getFocusedFile } from "@/hooks/useFocusedFile";
import {
  useCollectionMembership,
  useFileActions,
  type FileActions,
} from "@/hooks/useFileActions";
import { useCommandList, useRunCommand } from "@/hooks/useCommands";
import { useExcludeFolder } from "@/hooks/useExcludeFolder";
import { useReadOnly } from "@/hooks/useReadOnly";
import { useFolderPathActions } from "@/hooks/useFolderPathActions";
import { useWatchLater } from "@/hooks/useWatchLater";
import { useI18n, type TFunc } from "@/i18n/I18nProvider";
import type { FileRow } from "@/ipc/types";
import { mediaSortId } from "@/lib/mediaSortId";
import { mediaSrcOf } from "@/lib/mediaSrc";
import { isRemoteId } from "@/lib/remote";
import { fileNameOf, folderPathOf } from "@/lib/relPath";
import { applicableCommands, commandName } from "@/lib/commands";
import { showFolderInLibrary } from "@/lib/ui-events";
import { copyImageToClipboard } from "@/routes/MediaDetail/utils";
import { usePreferences } from "@/settings/PreferencesProvider";
import {
  formatChords,
  GRID_BINDINGS,
  isContextMenuKey,
} from "@/settings/keybindings";
import { isNormalizedFolderPath } from "@shared/folderPath";
import { MAX_BULK_FILES } from "@shared/tags";
import { isTyping } from "@/lib/keyTarget";

/** The attribute a file's card or row carries, so the menu can tell which was clicked. */
const FILE_KEY_ATTR = "data-file-key";
/** The attribute a folder card or row carries (FolderCard, FolderRow). */
const FOLDER_PATH_ATTR = "data-folder-path";
/** The files under that folder, which excluding it hides. */
const FOLDER_COUNT_ATTR = "data-folder-count";

const NO_FILES: FileRow[] = [];
const RATINGS = [0, 1, 2, 3, 4, 5];

function cardOf(target: EventTarget | null): Element | null {
  return target instanceof Element
    ? target.closest(`[${FILE_KEY_ATTR}], [${FOLDER_PATH_ATTR}]`)
    : null;
}

type MenuTarget = { file: FileRow } | { folder: string; count: number };

export function FileContextMenu({
  items,
  mediaBase,
  workspaceId,
  active,
  onOpenFolder,
  children,
}: {
  /** The files the view shows; a right-clicked card is looked up among them. */
  items: FileRow[];
  /** The workspace the folder cards are in (the active one). */
  workspaceId?: string;
  /** Base URL of the local media server, for copying an image. */
  mediaBase: string;
  /** The view is in the foreground: the menu key opens the menu on the focused file. */
  active: boolean;
  /** Enters a folder, as a click on its card does. */
  onOpenFolder?: (path: string) => void;
  children: ReactNode;
}) {
  const [target, setTarget] = useState<MenuTarget | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (!isContextMenuKey(e) || isTyping()) return;
      const focused = getFocusedFile();
      if (!focused) return;
      const key = mediaSortId(focused);
      const card = Array.from(
        rootRef.current?.querySelectorAll(`[${FILE_KEY_ATTR}]`) ?? [],
      ).find((el) => el.getAttribute(FILE_KEY_ATTR) === key);
      if (!card) return;
      e.preventDefault();
      // There is no pointer to open at: open under the focused card's corner.
      // The menu opens only from a contextmenu event on its trigger, so send
      // one from the card, as a right-click there would.
      const rect = card.getBoundingClientRect();
      card.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX: rect.left + 16,
          clientY: rect.bottom,
        }),
      );
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  return (
    <ContextMenu
      onOpenChange={(open) => {
        if (!open) setTarget(null);
      }}
    >
      <ContextMenuTrigger asChild>
        <div
          ref={rootRef}
          className="contents"
          onContextMenu={(e) => {
            const card = cardOf(e.target);
            const folder = card?.getAttribute(FOLDER_PATH_ATTR);
            // A paired PC's folders have nothing here to open or exclude.
            if (folder && workspaceId && !isRemoteId(workspaceId)) {
              const count = Number(card?.getAttribute(FOLDER_COUNT_ATTR));
              setTarget({ folder, count: Number.isFinite(count) ? count : 0 });
              return;
            }
            const key = card?.getAttribute(FILE_KEY_ATTR);
            const hit = key ? items.find((f) => mediaSortId(f) === key) : null;
            // Not on a card (the gaps between cards): no menu.
            if (!hit) {
              e.preventDefault();
              return;
            }
            setTarget({ file: hit });
          }}
        >
          {children}
        </div>
      </ContextMenuTrigger>
      {target && (
        <ContextMenuContent
          className="min-w-56"
          // The menu's keys are its own: the views' window listeners (focus
          // movement, "W", Esc leaving selection mode) must not act on them.
          onKeyDown={(e) => e.stopPropagation()}
          onEscapeKeyDown={stopEscape}
        >
          {"file" in target ? (
            <FileMenuGate file={target.file} mediaBase={mediaBase} />
          ) : (
            workspaceId && (
              <FolderMenuBody
                workspaceId={workspaceId}
                folder={target.folder}
                count={target.count}
                onOpen={onOpenFolder}
              />
            )
          )}
        </ContextMenuContent>
      )}
    </ContextMenu>
  );
}

/** A paired PC's file gets the menu that only looks at it. */
function FileMenuGate(props: { file: FileRow; mediaBase: string }) {
  return useReadOnly(props.file.workspaceId) ? (
    <ReadOnlyFileMenuBody {...props} />
  ) : (
    <FileMenuBody {...props} />
  );
}

/**
 * For a paired PC's file: open it, look at it, copy the image, save it here.
 * Nothing that changes it or hands it to this PC's shell, and nothing for a
 * selection, whose every action is an edit.
 */
function ReadOnlyFileMenuBody({
  file,
  mediaBase,
}: {
  file: FileRow;
  mediaBase: string;
}) {
  const { t } = useI18n();
  const selection = useSelection();
  const { activate } = useActivateFile();
  const { download } = useFileDownload();
  const { keybindingPreset } = usePreferences();
  const keys = GRID_BINDINGS[keybindingPreset];
  const imageSrc =
    file.kind === "image" && mediaBase
      ? mediaSrcOf(mediaBase, file.workspaceId, file.id)
      : "";

  if (selection.active && selection.isSelected(file)) {
    return (
      <ContextMenuItem onSelect={selection.exit}>
        <X />
        <span className="flex-1">{t("select.exit")}</span>
        <Shortcut>Esc</Shortcut>
      </ContextMenuItem>
    );
  }
  return (
    <>
      <ContextMenuItem onSelect={() => activate(file)}>
        <Play />
        <span className="flex-1">{t("fileMenu.open")}</span>
        <Shortcut>{formatChords(keys.open)}</Shortcut>
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => activate(file, { autoplay: false })}>
        <Info />
        <span className="flex-1">{t("fileMenu.inspect")}</span>
        <Shortcut>{formatChords(keys.inspect)}</Shortcut>
      </ContextMenuItem>
      {imageSrc && (
        <ContextMenuItem onSelect={() => copyImage(imageSrc, t)}>
          <ImageDown />
          {t("media.copyImage")}
        </ContextMenuItem>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem
        onSelect={() =>
          download({
            // The file's own workspace: rows of a host's All carry theirs.
            workspaceId: file.workspaceId,
            fileId: file.id,
            name: fileNameOf(file.relPath),
          })
        }
      >
        <Download />
        {t("remote.download")}
      </ContextMenuItem>
    </>
  );
}

function FileMenuBody({
  file,
  mediaBase,
}: {
  file: FileRow;
  mediaBase: string;
}) {
  const { t } = useI18n();
  const selection = useSelection();
  const watchLater = useWatchLater();
  const { activate } = useActivateFile();
  const { keybindingPreset } = usePreferences();
  const keys = GRID_BINDINGS[keybindingPreset];

  const inSelection = selection.active && selection.isSelected(file);
  // As in the command menu: no bulk edit while a picked folder's files are
  // still coming in, nor past the cap.
  const blocked =
    inSelection && (selection.pending || selection.count > MAX_BULK_FILES);
  const targets = useMemo(
    () => (!inSelection ? [file] : blocked ? NO_FILES : selection.rows),
    [inSelection, blocked, file, selection.rows],
  );
  const files = useFileActions(targets, watchLater);
  const single = inSelection ? null : files.single;
  const disabled = targets.length === 0;

  const folderPath = folderPathOf(file.relPath);
  const imageSrc =
    file.kind === "image" && mediaBase
      ? mediaSrcOf(mediaBase, file.workspaceId, file.id)
      : "";

  return (
    <>
      {inSelection && (
        <>
          <ContextMenuLabel data-testid="file-menu-count">
            <CircleCheck className="text-primary" />
            {t("command.selectedFiles", { count: selection.count })}
          </ContextMenuLabel>
          {blocked && !selection.pending && (
            <ContextMenuLabel>
              {t("select.bulkFileLimit", { max: MAX_BULK_FILES })}
            </ContextMenuLabel>
          )}
          <ContextMenuSeparator />
        </>
      )}
      {single && (
        <>
          <ContextMenuItem onSelect={() => activate(file)}>
            <Play />
            <span className="flex-1">{t("fileMenu.open")}</span>
            <Shortcut>{formatChords(keys.open)}</Shortcut>
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => activate(file, { autoplay: false })}>
            <Info />
            <span className="flex-1">{t("fileMenu.inspect")}</span>
            <Shortcut>{formatChords(keys.inspect)}</Shortcut>
          </ContextMenuItem>
          <ContextMenuItem onSelect={single.openExternal}>
            <ExternalLink />
            {t("media.openExternal")}
          </ContextMenuItem>
          {imageSrc && (
            <ContextMenuItem onSelect={() => copyImage(imageSrc, t)}>
              <ImageDown />
              {t("media.copyImage")}
            </ContextMenuItem>
          )}
          <ContextMenuSeparator />
        </>
      )}
      <ContextMenuItem disabled={disabled} onSelect={files.toggleFavorite}>
        <Heart />
        {files.favorite === "all" ? t("favorite.remove") : t("favorite.add")}
        {files.favorite === "some" && <SomeBadge t={t} />}
      </ContextMenuItem>
      <ContextMenuItem
        disabled={disabled || !files.toggleWatchLater}
        onSelect={() => files.toggleWatchLater?.()}
      >
        <Clock />
        <span className="flex-1">
          {files.watchLater === "all"
            ? t("watchLater.remove")
            : t("watchLater.add")}
        </span>
        {files.watchLater === "some" && <SomeBadge t={t} />}
        {/* The "W" key acts on the focused card, not on a selection. */}
        {single && <Shortcut>W</Shortcut>}
      </ContextMenuItem>
      <RatingSub t={t} files={files} disabled={disabled} />
      <CollectionsSub
        t={t}
        targets={targets}
        files={files}
        disabled={disabled}
      />
      <CommandsSub t={t} targets={targets} disabled={disabled} />
      {single && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={single.openFolder}>
            <FolderOpen />
            {t("media.openFolder")}
          </ContextMenuItem>
          {isNormalizedFolderPath(folderPath) && (
            <ContextMenuItem
              onSelect={() =>
                showFolderInLibrary({
                  workspaceId: file.workspaceId,
                  path: folderPath,
                })
              }
            >
              <FolderSearch />
              {t("folder.showInLibrary")}
            </ContextMenuItem>
          )}
          <ContextMenuItem onSelect={single.copyPath}>
            <Copy />
            {t("media.copyFilePath")}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem
            className="text-error data-[highlighted]:text-error"
            // After the menu has closed and handed focus back, so the
            // confirmation keeps it (as the command menu's closeThen does).
            onSelect={() =>
              window.setTimeout(() => void single.deleteFromIndex(), 0)
            }
          >
            <Trash2 />
            {t("media.deleteFromIndex")}
          </ContextMenuItem>
        </>
      )}
      {inSelection && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={selection.exit}>
            <X />
            <span className="flex-1">{t("select.exit")}</span>
            <Shortcut>Esc</Shortcut>
          </ContextMenuItem>
        </>
      )}
    </>
  );
}

function FolderMenuBody({
  workspaceId,
  folder,
  count,
  onOpen,
}: {
  workspaceId: string;
  folder: string;
  count: number;
  onOpen?: (path: string) => void;
}) {
  const { t } = useI18n();
  const exclude = useExcludeFolder();
  const paths = useFolderPathActions();
  return (
    <>
      {onOpen && (
        <ContextMenuItem onSelect={() => onOpen(folder)}>
          <Folder />
          {t("fileMenu.open")}
        </ContextMenuItem>
      )}
      <ContextMenuItem
        onSelect={() => paths.openInFileManager(workspaceId, folder)}
      >
        <FolderOpen />
        {t("folder.openInFileManager")}
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => paths.copyPath(workspaceId, folder)}>
        <Copy />
        {t("folder.copyPath")}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        // After the menu has closed and handed focus back, so the confirmation
        // keeps it (as the file menu's delete does).
        onSelect={() =>
          window.setTimeout(() => void exclude(workspaceId, folder, count), 0)
        }
      >
        <FolderX />
        {t("folder.excludeFromScans")}
      </ContextMenuItem>
    </>
  );
}

/**
 * Esc is the menu's too, but it is handled on the document before it reaches
 * the menu, and the menu is gone by the time it would bubble through it: stop
 * it there, or it goes on to leave selection mode (SelectionLayer).
 */
function stopEscape(e: KeyboardEvent) {
  e.stopPropagation();
}

function copyImage(src: string, t: TFunc) {
  copyImageToClipboard(src).then(
    () => toast.success(t("media.imageCopied")),
    (e: unknown) => {
      console.error("copy image failed:", e);
      toast.error(t("media.imageCopyFailed"));
    },
  );
}

function Shortcut({ children }: { children: ReactNode }) {
  return (
    <span className="ml-auto pl-4 font-mono text-2xs text-muted">
      {children}
    </span>
  );
}

function SomeBadge({ t }: { t: TFunc }) {
  return (
    <span className="ml-auto rounded-full border border-border-strong px-1.5 text-[10px] leading-4 text-fg">
      {t("fileMenu.some")}
    </span>
  );
}

function Stars({ rating }: { rating: number }) {
  return (
    <span className="text-xs tracking-wider text-warn" aria-hidden>
      {"★".repeat(rating)}
      {"☆".repeat(5 - rating)}
    </span>
  );
}

function RatingSub({
  t,
  files,
  disabled,
}: {
  t: TFunc;
  files: FileActions;
  disabled: boolean;
}) {
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger disabled={disabled}>
        <Star />
        <span className="flex-1">{t("command.pageRating")}</span>
        {files.rating == null ? (
          <span className="text-xs text-muted">{t("command.ratingMixed")}</span>
        ) : (
          <Stars rating={files.rating} />
        )}
      </ContextMenuSubTrigger>
      <ContextMenuSubContent
        onEscapeKeyDown={stopEscape}
        className="min-w-44"
        onKeyDown={(e) => {
          e.stopPropagation();
          // A digit picks the rating outright, as in the command menu: press
          // the row, so the menu closes the way a click would close it.
          if (/^[0-5]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
            e.preventDefault();
            e.currentTarget
              .querySelector<HTMLElement>(`[data-rating="${e.key}"]`)
              ?.click();
          }
        }}
      >
        {files.rating == null && (
          <ContextMenuLabel>{t("select.ratingMixed")}</ContextMenuLabel>
        )}
        {RATINGS.map((n) => (
          <ContextMenuItem
            key={n}
            data-rating={n}
            onSelect={() => files.setRating(n)}
          >
            {files.rating === n ? (
              <Check className="text-primary" />
            ) : (
              <span className="w-4 shrink-0" aria-hidden />
            )}
            <span className="flex-1">
              {n === 0 ? (
                t("command.ratingNone")
              ) : (
                <>
                  <span className="sr-only">
                    {t("command.ratingStars", { rating: n })}
                  </span>
                  <Stars rating={n} />
                </>
              )}
            </span>
            <Shortcut>{n}</Shortcut>
          </ContextMenuItem>
        ))}
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
}

function CollectionsSub({
  t,
  targets,
  files,
  disabled,
}: {
  t: TFunc;
  targets: FileRow[];
  files: FileActions;
  disabled: boolean;
}) {
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger disabled={disabled}>
        <FolderPlus />
        <span className="flex-1">{t("command.pageCollections")}</span>
      </ContextMenuSubTrigger>
      <ContextMenuSubContent
        onEscapeKeyDown={stopEscape}
        className="max-h-80 min-w-44 overflow-y-auto"
        onKeyDown={(e) => e.stopPropagation()}
      >
        {/* Mounted only while the submenu is open: reading membership scans
            every collection's items (see useCollectionMembership). */}
        <CollectionItems t={t} targets={targets} files={files} />
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
}

function CommandsSub({
  t,
  targets,
  disabled,
}: {
  t: TFunc;
  targets: FileRow[];
  disabled: boolean;
}) {
  const commands = applicableCommands(useCommandList(), targets);
  const run = useRunCommand();
  return (
    <ContextMenuSub>
      <ContextMenuSubTrigger disabled={disabled} data-testid="file-menu-run">
        <Terminal />
        <span className="flex-1">{t("runCommand.menu")}</span>
      </ContextMenuSubTrigger>
      <ContextMenuSubContent
        onEscapeKeyDown={stopEscape}
        className="max-h-80 min-w-44 overflow-y-auto"
        onKeyDown={(e) => e.stopPropagation()}
      >
        {commands.length === 0 ? (
          <ContextMenuItem disabled>{t("runCommand.none")}</ContextMenuItem>
        ) : (
          commands.map((command) => (
            <ContextMenuItem
              key={command.id}
              onSelect={() => run(command, targets)}
            >
              {commandName(t, command)}
            </ContextMenuItem>
          ))
        )}
      </ContextMenuSubContent>
    </ContextMenuSub>
  );
}

function CollectionItems({
  t,
  targets,
  files,
}: {
  t: TFunc;
  targets: FileRow[];
  files: FileActions;
}) {
  const collections = useCollectionMembership(targets);
  if (collections.length === 0) {
    return <ContextMenuItem disabled>{t("collection.empty")}</ContextMenuItem>;
  }
  return collections.map((c) => (
    <ContextMenuItem key={c.id} onSelect={() => files.toggleCollection(c)}>
      {c.included === "all" ? (
        <Check className="text-primary" />
      ) : c.emoji ? (
        <span className="w-4 shrink-0 text-center" aria-hidden>
          {c.emoji}
        </span>
      ) : (
        <span className="w-4 shrink-0" aria-hidden />
      )}
      <span className="flex-1 truncate">{c.name}</span>
      {c.included === "some" && <SomeBadge t={t} />}
    </ContextMenuItem>
  ));
}

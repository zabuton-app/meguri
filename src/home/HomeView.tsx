// Home: what there is to look at, in modules on a grid of four columns. Shown
// by the app's shell (routes/Home) in place of the list while Home is the
// active workspace.
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { useNavigate } from "react-router";
import { ScrollArea } from "@/components/ui/scroll-area";
import { getFocusedFile } from "@/hooks/useFocusedFile";
import { useWatchLater } from "@/hooks/useWatchLater";
import { useI18n } from "@/i18n/I18nProvider";
import type { FileRow, SearchQuery } from "@/ipc/types";
import { fileHref } from "@/lib/fileHref";
import { isLayerOnTop, isTyping } from "@/lib/keyTarget";
import { GRID_BINDINGS, matchAny } from "@/settings/keybindings";
import { usePreferences } from "@/settings/PreferencesProvider";
import { AddModuleMenu, HomeEditBar } from "./HomeEditBar";
import type { HomeEditing } from "./HomeEditButton";
import { HomeGrid } from "./HomeGrid";
import { HomeModule } from "./HomeModule";
import { addModule, arrange, fromGrid, removeModule, settled } from "./layout";
import {
  boxHeight,
  boxWidth,
  outerHeight,
  outerWidth,
  ROW_GAP,
  STACK_BELOW,
} from "./metrics";
import type { ModuleEdit } from "./ModuleEditHeader";
import type { HomeModuleSpec, HomeQueryId } from "./modules";
import { useHomeLayout } from "./useHomeLayout";

export interface HomeViewScreenProps extends HomeEditing {
  mediaBase: string;
  /** Home is in front: its keys work. */
  active: boolean;
  onSeeAll: (conditions: SearchQuery | null, files: FileRow[]) => void;
  /** A card was pressed or had a key pressed on it, which may open it: the
   *  files of its module, in order. */
  onTouch: (file: FileRow, files: FileRow[]) => void;
}

export default function HomeView({
  mediaBase,
  active,
  editing,
  onEdit,
  onSeeAll,
  onTouch,
}: HomeViewScreenProps): ReactNode {
  const { t } = useI18n();
  const watchLater = useWatchLater();
  const rootRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => setWidth(root.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  const stacked = width !== null && width < STACK_BELOW;
  const { modules: stored, save } = useHomeLayout();
  const modules = useMemo(() => stored && settled(stored), [stored]);
  const arranging = editing && !stacked;
  useHomeKeys(rootRef, active && !arranging);
  useFocusOnEditing(rootRef, editing);
  const focusAfterRemoving = useFocusAfterRemoving(rootRef, modules);

  const onAdd = (query: HomeQueryId) => {
    if (!modules) return;
    save(addModule(modules, query, crypto.randomUUID()));
    onEdit(true);
  };
  const onRemove = (id: string) => {
    if (!modules) return;
    focusAfterRemoving(modules.findIndex((m) => m.id === id));
    save(removeModule(modules, id));
  };
  const editOf = (id: string): ModuleEdit | undefined =>
    modules && arranging
      ? {
          onChange: (patch) =>
            save(modules.map((m) => (m.id === id ? { ...m, ...patch } : m))),
          onArrange: (how) => {
            const next = arrange(modules, id, how);
            if (next) save(next);
          },
          canArrange: (how) => arrange(modules, id, how) !== null,
        }
      : undefined;

  const moduleOf = (spec: HomeModuleSpec, width: number) => (
    <HomeModule
      key={spec.id}
      spec={spec}
      first={spec === modules?.[0]}
      style={stacked ? { height: outerHeight(spec.h) } : undefined}
      width={boxWidth(stacked ? width : outerWidth(spec.w, width))}
      height={boxHeight(spec.h)}
      mediaBase={mediaBase}
      active={active}
      watchLater={watchLater}
      onSeeAll={onSeeAll}
      onTouch={onTouch}
      onRemove={() => onRemove(spec.id)}
      edit={editOf(spec.id)}
    />
  );

  return (
    <ScrollArea className="h-full" fillViewport>
      <div
        data-slot="home-view"
        // A module on its way to a new place is no reason to scroll sideways.
        // The right margin is the left one plus the scrollbar (w-2.5), which
        // lies over it. Always, so that nothing moves as the bar comes and goes.
        className="min-w-0 overflow-x-clip p-4 pr-6.5 pt-3"
      >
        <div ref={rootRef}>
          {width !== null && modules && (
            <>
              {editing && (
                <HomeEditBar
                  stacked={stacked}
                  onDone={() => onEdit(false)}
                  onAdd={onAdd}
                  onReset={() => save(null)}
                />
              )}
              {modules.length === 0 ? (
                <div className="flex flex-col items-center gap-3 py-16 text-sm text-muted">
                  <p>{t("home.empty")}</p>
                  {!arranging && <AddModuleMenu onAdd={onAdd} />}
                </div>
              ) : stacked ? (
                <div className="flex flex-col" style={{ rowGap: ROW_GAP }}>
                  {modules.map((spec) => moduleOf(spec, width))}
                </div>
              ) : (
                <HomeGrid
                  modules={modules}
                  width={width}
                  editing={arranging}
                  onArranged={(layout) => {
                    const next = fromGrid(modules, layout);
                    if (JSON.stringify(next) !== JSON.stringify(modules))
                      save(next);
                  }}
                >
                  {modules.map((spec) => (
                    <div key={spec.id}>{moduleOf(spec, width)}</div>
                  ))}
                </HomeGrid>
              )}
            </>
          )}
        </div>
      </div>
    </ScrollArea>
  );
}

/** The focus goes to the edit mode's bar as it starts, and back to the button in
 *  the title bar as it ends: the one pressed for that goes with the bar. */
function useFocusOnEditing(
  rootRef: RefObject<HTMLDivElement | null>,
  editing: boolean,
) {
  const before = useRef(editing);
  useEffect(() => {
    if (before.current === editing) return;
    before.current = editing;
    const next = editing
      ? rootRef.current?.querySelector<HTMLElement>(
          '[data-slot="home-edit-bar"] button',
        )
      : editButton();
    next?.focus();
  }, [rootRef, editing]);
}

const editButton = () =>
  document.querySelector<HTMLElement>('[data-slot="home-edit"]');

/** A removed module takes the focused button with it: the focus goes to the
 *  module now in its place, or to what adds one. */
function useFocusAfterRemoving(
  rootRef: RefObject<HTMLDivElement | null>,
  modules: readonly HomeModuleSpec[] | undefined,
): (index: number) => void {
  const removed = useRef<number | null>(null);
  useEffect(() => {
    const root = rootRef.current;
    if (removed.current === null || !root) return;
    const menus = root.querySelectorAll<HTMLElement>(
      '[data-slot="home-module-menu"]',
    );
    const next =
      menus[Math.min(removed.current, menus.length - 1)] ??
      root.querySelector<HTMLElement>('[data-slot="home-add"]') ??
      editButton();
    removed.current = null;
    next?.focus();
  }, [rootRef, modules]);
  return useCallback((index) => {
    removed.current = index;
  }, []);
}

/**
 * The list views' keys, on the modules: left and right go through a module's
 * files, up and down go to the next module. They move the real focus, unlike
 * useGridKeyboardNav's ring, as no card here is ever virtualized away.
 */
function useHomeKeys(
  rootRef: RefObject<HTMLDivElement | null>,
  active: boolean,
) {
  const navigate = useNavigate();
  const { keybindingPreset } = usePreferences();

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    const root = rootRef.current;
    if (!root || isTyping() || isLayerOnTop(root)) return;
    const keys = GRID_BINDINGS[keybindingPreset];
    const modules = [
      ...root.querySelectorAll<HTMLElement>('[data-slot="home-module"]'),
    ]
      .map((m) => [...m.querySelectorAll<HTMLElement>("[data-file-key] > a")])
      .filter((links) => links.length > 0);

    const at = document.activeElement;
    const card = at?.closest("[data-file-key]");
    const row = modules.findIndex((links) =>
      links.some((link) => link.parentElement === card),
    );
    // Something else has the focus (a module's button): the key is its own.
    if (row < 0 && at && at !== document.body) return;

    if (matchAny(e, keys.inspect)) {
      const file = getFocusedFile();
      if (row < 0 || at?.parentElement !== card || !file) return;
      e.preventDefault();
      void navigate(fileHref(file.id, file.workspaceId, { autoplay: false }));
      return;
    }

    const across =
      Number(matchAny(e, keys.right)) - Number(matchAny(e, keys.left));
    const down = Number(matchAny(e, keys.down)) - Number(matchAny(e, keys.up));
    if ((!across && !down) || modules.length === 0) return;
    e.preventDefault();
    if (row < 0) {
      focusCard(modules[0][0]);
      return;
    }
    const links = modules[row];
    const index = links.findIndex((l) => l.parentElement === card);
    // A list goes on downwards: its rows come before the next module.
    const beyond = modules[row + down];
    const next = across
      ? links[index + across]
      : (inList(at) && links[index + down]) ||
        // Up into a list is back to where down left it.
        (down < 0 && inList(beyond?.[0]) ? beyond.at(-1) : beyond?.[0]);
    if (next) focusCard(next);
  });

  useEffect(() => {
    if (!active) return;
    const listener = (e: KeyboardEvent) => onKey(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [active]);
}

const inList = (el: Element | null | undefined) =>
  el?.closest('[data-view^="list"]') != null;

/** Scrolls by the module, then to the card, as a module can be taller than the
 *  window. Not to a card of a carousel: that would also move the carousel,
 *  which does that on its own (CarouselView). */
function focusCard(link: HTMLElement) {
  link.focus({ preventScroll: true });
  const module = link.closest('[data-slot="home-module"]');
  module?.scrollIntoView({ block: "nearest" });
  if (module?.getAttribute("data-view") !== "carousel")
    link.scrollIntoView({ block: "nearest" });
}

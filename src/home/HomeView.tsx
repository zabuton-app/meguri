// Home: what there is to look at, in modules on a grid of four columns. Shown
// by the app's shell (routes/Home) in place of the list while Home is the
// active workspace.
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { useNavigate } from "react-router";
import { ScrollArea } from "@/components/ui/scroll-area";
import { getFocusedFile } from "@/hooks/useFocusedFile";
import { useWatchLater } from "@/hooks/useWatchLater";
import type { FileRow, SearchQuery } from "@/ipc/types";
import { fileHref } from "@/lib/fileHref";
import { isLayerOnTop, isTyping } from "@/lib/keyTarget";
import { GRID_BINDINGS, matchAny } from "@/settings/keybindings";
import { usePreferences } from "@/settings/PreferencesProvider";
import { HEADER_HEIGHT, HomeModule } from "./HomeModule";
import { DEFAULT_LAYOUT, type HomeModuleSpec } from "./modules";

const COLUMNS = 4;
const COLUMN_GAP = 16;
const ROW_HEIGHT = 210;
const ROW_GAP = 30;
/** Below this the modules stack in one column, in reading order. */
const STACK_BELOW = 900;

export interface HomeViewScreenProps {
  mediaBase: string;
  /** Home is in front: its keys work. */
  active: boolean;
  onSeeAll: (conditions: SearchQuery | null, files: FileRow[]) => void;
  /** A card was pressed or had a key pressed on it, which may open it: the
   *  files of its module, in order. */
  onTouch: (file: FileRow, files: FileRow[]) => void;
}

const outerHeight = (rows: number) => ROW_HEIGHT * rows + ROW_GAP * (rows - 1);

function outerWidth(columns: number, width: number): number {
  const column = (width - COLUMN_GAP * (COLUMNS - 1)) / COLUMNS;
  return column * columns + COLUMN_GAP * (columns - 1);
}

export default function HomeView({
  mediaBase,
  active,
  onSeeAll,
  onTouch,
}: HomeViewScreenProps): ReactNode {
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

  useHomeKeys(rootRef, active);

  const stacked = width !== null && width < STACK_BELOW;
  const styleOf = ({ x, y, w, h }: HomeModuleSpec): CSSProperties =>
    stacked
      ? { height: outerHeight(h) }
      : {
          gridColumn: `${x + 1} / span ${w}`,
          gridRow: `${y + 1} / span ${h}`,
        };

  return (
    <ScrollArea className="h-full" fillViewport>
      <div data-slot="home-view" className="min-w-0 p-4">
        <div
          ref={rootRef}
          className={stacked ? "flex flex-col" : "grid"}
          style={{
            columnGap: COLUMN_GAP,
            rowGap: ROW_GAP,
            ...(!stacked && {
              gridTemplateColumns: `repeat(${COLUMNS}, minmax(0, 1fr))`,
              gridAutoRows: ROW_HEIGHT,
            }),
          }}
        >
          {width !== null &&
            DEFAULT_LAYOUT.map((spec) => (
              <HomeModule
                key={spec.id}
                spec={spec}
                style={styleOf(spec)}
                width={stacked ? width : outerWidth(spec.w, width)}
                height={outerHeight(spec.h) - HEADER_HEIGHT}
                mediaBase={mediaBase}
                active={active}
                watchLater={watchLater}
                onSeeAll={onSeeAll}
                onTouch={onTouch}
                onRemove={() => {}}
              />
            ))}
        </div>
      </div>
    </ScrollArea>
  );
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
      .map((m) => [
        ...m.querySelectorAll<HTMLElement>('[data-slot="home-card"] > a'),
      ])
      .filter((links) => links.length > 0);

    const at = document.activeElement;
    const card = at?.closest('[data-slot="home-card"]');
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
    const next = across
      ? links[links.findIndex((l) => l.parentElement === card) + across]
      : modules[row + down]?.[0];
    if (next) focusCard(next);
  });

  useEffect(() => {
    if (!active) return;
    const listener = (e: KeyboardEvent) => onKey(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [active]);
}

/** Scrolls by the module: scrolling to the card itself would also move the
 *  carousel it is in, which does that on its own (CarouselView). */
function focusCard(link: HTMLElement) {
  link.focus({ preventScroll: true });
  link
    .closest('[data-slot="home-module"]')
    ?.scrollIntoView({ block: "nearest" });
}

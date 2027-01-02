// Home on a phone (#1146), in the place of LibraryPage while Home is selected:
// modules of its own, in one column. A tablet shows those arranged on the
// desktop, where they were put.
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";
import { ChevronDown } from "lucide-react";
import { HOME_COLUMNS, type RemoteHome } from "@shared/ipc/schema";
import { settled } from "@/home/layout";
import {
  boxWidth,
  COLUMN_GAP,
  outerWidth,
  ROW_GAP,
  ROW_HEIGHT,
  STACK_BELOW,
} from "@/home/metrics";
import { DEFAULT_LAYOUT, type HomeQueryId } from "@/home/modules";
import { useWatchLater } from "@/hooks/useWatchLater";
import { useI18n } from "@/i18n/I18nProvider";
import type { FileRow } from "@/ipc/types";
import {
  DISCOVER_BUTTON_ROOM,
  DiscoverButton,
} from "../discover/DiscoverButton";
import { Panel, SCREEN_SCROLL } from "../Frame";
import { DisplayMenu } from "../DisplayMenu";
import { useFileMenu } from "../useFileMenu";
import { useWide } from "../useWide";
import { PHONE_MODULES } from "./modules";
import { PhoneHomeModule } from "./PhoneHomeModule";

export function PhoneHome({
  home,
  onOpen,
  onSeeAll,
  onDiscover,
  onSwitchWorkspace,
  nowPlaying,
  scrollTop,
}: {
  home: RemoteHome;
  /** With the module's files as they are now, and its query. */
  onOpen: (file: FileRow, files: FileRow[], query: HomeQueryId) => void;
  onSeeAll: (query: HomeQueryId) => void;
  onDiscover: () => void;
  /** Given only when there is something else to switch to. */
  onSwitchWorkspace?: () => void;
  nowPlaying?: ReactNode;
  /** Where it was scrolled to, kept by the caller while a See all is shown. */
  scrollTop: MutableRefObject<number>;
}) {
  const { t } = useI18n();
  const wide = useWide();
  const watchLater = useWatchLater();
  const [openMenu, menu] = useFileMenu(watchLater);
  const scrollRef = useRef<HTMLDivElement>(null);
  const at = useRef(0);
  const columnRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  const measured = width !== null;
  const { layout } = home;
  const modules = useMemo(
    () => (wide ? settled(layout ?? DEFAULT_LAYOUT) : PHONE_MODULES),
    [wide, layout],
  );
  // One grid for both, so that the modules stay as a tablet is turned.
  const placed = wide && measured && width >= STACK_BELOW;

  useLayoutEffect(() => {
    const column = columnRef.current;
    if (!column) return;
    const measure = () => setWidth(column.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(column);
    return () => observer.disconnect();
    // Turning a tablet swaps the whole layout, and the column with it.
  }, [wide]);

  // The modules have fixed heights, so the place is there before their files.
  useLayoutEffect(() => {
    if (!measured || !scrollRef.current) return;
    scrollRef.current.scrollTop = at.current = scrollTop.current;
    return () => {
      scrollTop.current = at.current;
    };
  }, [measured, scrollTop, wide]);

  const body = (
    <div
      ref={scrollRef}
      data-slot="home-view"
      onScroll={(e) => {
        at.current = e.currentTarget.scrollTop;
      }}
      className={`flex-1 ${SCREEN_SCROLL}`}
    >
      {/* The rest of a carousel is no reason to scroll sideways. */}
      <div className="overflow-x-clip p-3">
        <div
          ref={columnRef}
          className="grid"
          style={{
            paddingBottom: DISCOVER_BUTTON_ROOM,
            columnGap: COLUMN_GAP,
            rowGap: ROW_GAP,
            gridTemplateColumns: `repeat(${placed ? HOME_COLUMNS : 1}, minmax(0, 1fr))`,
            gridAutoRows: placed ? ROW_HEIGHT : undefined,
          }}
        >
          {modules.length === 0 && (
            <p className="col-span-full py-16 text-center text-sm text-muted">
              {t("home.empty")}
            </p>
          )}
          {measured &&
            modules.map((spec) => (
              <PhoneHomeModule
                key={spec.id}
                spec={spec}
                width={boxWidth(placed ? outerWidth(spec.w, width) : width)}
                style={
                  placed
                    ? {
                        gridColumn: `${spec.x + 1} / span ${spec.w}`,
                        gridRow: `${spec.y + 1} / span ${spec.h}`,
                      }
                    : undefined
                }
                home={home}
                watchLater={watchLater}
                onOpen={onOpen}
                onSeeAll={onSeeAll}
                onMenu={openMenu}
              />
            ))}
        </div>
      </div>
    </div>
  );

  const title = t("workspace.home");
  if (wide)
    return (
      <Panel
        as="main"
        slot="content-panel"
        className="flex min-w-0 flex-1 flex-col"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border p-3">
          <h1 className="truncate text-lg font-semibold">{title}</h1>
          <div className="relative shrink-0">
            <DisplayMenu />
          </div>
        </header>
        {body}
        <DiscoverButton onClick={onDiscover} />
        {nowPlaying}
        {menu}
      </Panel>
    );
  return (
    <>
      <Panel
        as="div"
        slot="title-bar"
        className="flex shrink-0 items-center justify-between gap-2 p-3 text-fg"
      >
        {onSwitchWorkspace ? (
          <button
            type="button"
            onClick={onSwitchWorkspace}
            aria-label={t("phone.switchWorkspace")}
            className="flex min-h-11 min-w-0 items-center gap-1 text-left text-lg font-semibold"
          >
            <span className="truncate">{title}</span>
            <ChevronDown className="h-4 w-4 shrink-0 text-muted" aria-hidden />
          </button>
        ) : (
          <h1 className="truncate text-lg font-semibold">{title}</h1>
        )}
        <div className="relative shrink-0">
          <DisplayMenu />
        </div>
      </Panel>
      <Panel
        as="main"
        slot="content-panel"
        className="flex min-h-0 flex-1 flex-col"
      >
        {body}
        <DiscoverButton onClick={onDiscover} />
      </Panel>
      {nowPlaying}
      {menu}
    </>
  );
}

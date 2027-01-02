import { useState } from "react";
import type { SharedPeer } from "@shared/ipc/schema";
import {
  ALL_ID,
  HOME_ID,
  WATCH_LATER_ID,
  collectionIdOf,
  collectionTarget,
} from "@shared/workspaceIds";
import { PeerRailGroupView } from "@/components/PeerRailGroupView";
import {
  RAIL_SCROLLBAR,
  TILE,
  TILE_IDLE,
  TILE_SELECTED,
} from "@/components/railTiles";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useI18n } from "@/i18n/I18nProvider";
import { appGlyph, appName } from "@/lib/appName";
import { initials } from "@/lib/initials";
import { cn } from "@/lib/utils";
import { useHostLogo } from "./logo";
import { entryIcon, type Entry } from "./WorkspacePicker";

// The desktop's workspace rail (src/components/WorkspaceRail.tsx), on the
// chrome beside the library panel: its tiles, order, divider and scrolling.
// Read-only, so none of its editing controls or its bottom tiles.
export function WorkspaceRail({
  workspaces,
  peers = [],
  current,
  onSelect,
}: {
  workspaces: Entry[];
  /** The other PCs the host is connected to, a group each after its own. */
  peers?: SharedPeer[];
  current: string;
  onSelect: (id: string) => void;
}) {
  const { t, lang } = useI18n();
  const logo = useHostLogo();
  const [collapsed, toggle] = useCollapsedPeers();
  // The src that failed to load, so a new one gets its own try.
  const [failed, setFailed] = useState<string | null>(null);

  const watchLaterId = collectionTarget(WATCH_LATER_ID);
  const pinned = workspaces.filter((w) => w.id === HOME_ID || w.id === ALL_ID);
  const watchLater = workspaces.filter((w) => w.id === watchLaterId);
  const collections = workspaces.filter(
    (w) => w.id !== watchLaterId && collectionIdOf(w.id) !== null,
  );
  const folders = workspaces.filter(
    (w) => !pinned.includes(w) && collectionIdOf(w.id) === null,
  );
  // The desktop always has tiles above its divider; here it only separates
  // the workspaces from something.
  const divider = folders.length > 0 && folders.length < workspaces.length;

  const tile = (w: Entry) => {
    const selected = w.id === current;
    const label = w.id === ALL_ID ? t("workspace.all") : w.label;
    return (
      <button
        key={w.id}
        type="button"
        onClick={() => onSelect(w.id)}
        aria-label={label}
        title={
          w.count === undefined
            ? label
            : `${label} (${w.count.toLocaleString(lang)})`
        }
        aria-current={selected ? "true" : undefined}
        className={cn(
          TILE,
          "text-sm font-semibold",
          selected ? TILE_SELECTED : TILE_IDLE,
        )}
      >
        {w.emoji ? (
          <span className="text-xl leading-none">{w.emoji}</span>
        ) : (
          (entryIcon(
            w.id,
            // A filled house is a blot; the desktop leaves it in outline.
            cn("size-5", selected && w.id !== HOME_ID && "fill-current"),
          ) ?? initials(w.label))
        )}
      </button>
    );
  };

  return (
    <nav
      data-slot="workspace-rail"
      className="flex h-full w-16 shrink-0 flex-col items-center gap-2 pb-3 pt-1 text-fg"
    >
      {logo && logo !== failed ? (
        <img
          src={logo}
          alt={appName()}
          draggable={false}
          onError={() => setFailed(logo)}
          className="size-[50px] shrink-0"
        />
      ) : (
        // As tall as the logo, so the tiles do not move when it fails.
        <span
          className="flex size-[50px] shrink-0 items-center justify-center text-[30px] leading-none font-bold"
          aria-hidden
        >
          {appGlyph()}
        </span>
      )}
      <ScrollArea
        type="scroll"
        className="min-h-0 w-full flex-1"
        viewportClassName="px-1 pt-1"
        scrollbarClassName={RAIL_SCROLLBAR}
      >
        <div className="flex w-full flex-col items-center gap-2 pb-1">
          {pinned.map(tile)}
          {watchLater.map(tile)}
          {collections.map(tile)}
          {divider && (
            <div data-rail-divider className="my-1 h-px w-8 bg-border" />
          )}
          {folders.map(tile)}
          {peers.map((peer) => (
            <PeerRailGroupView
              key={peer.id}
              peer={{ ...peer, collapsed: collapsed.includes(peer.id) }}
              activeId={current}
              onOpen={onSelect}
              onToggle={() => toggle(peer.id)}
            />
          ))}
        </div>
      </ScrollArea>
    </nav>
  );
}

const COLLAPSED_KEY = "meguri.phone.peerCollapsed";

// Kept on the phone rather than written to the host: the desktop's own
// collapsed state is its user's, and a phone has no say in it.
function useCollapsedPeers(): [string[], (id: string) => void] {
  const [ids, setIds] = useState<string[]>(() => {
    try {
      const stored: unknown = JSON.parse(
        localStorage.getItem(COLLAPSED_KEY) ?? "[]",
      );
      return Array.isArray(stored)
        ? stored.filter((x): x is string => typeof x === "string")
        : [];
    } catch {
      return [];
    }
  });
  const toggle = (id: string) => {
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    setIds(next);
    try {
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next));
    } catch {
      // Private mode: the choice just is not remembered.
    }
  };
  return [ids, toggle];
}

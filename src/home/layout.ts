// Changes to Home's layout, apart from dragging. Every one gives the modules
// in reading order with no gap above any, as the grid itself would put them.
import {
  cloneLayout,
  moveElement,
  verticalCompactor,
  type Layout,
  type LayoutItem,
} from "react-grid-layout/core";
import { HOME_COLUMNS, HOME_MAX_ROWS } from "@shared/ipc/schema";
import type { HomeModuleSpec, HomeQueryId, HomeViewId } from "./modules";

export type Arrangement =
  | "left"
  | "right"
  | "up"
  | "down"
  | "wider"
  | "narrower"
  | "taller"
  | "shorter";

/** Top to bottom, then left to right. */
export function readingOrder(
  modules: readonly HomeModuleSpec[],
): HomeModuleSpec[] {
  return [...modules].sort((a, b) => a.y - b.y || a.x - b.x);
}

export function toGrid(modules: readonly HomeModuleSpec[]): LayoutItem[] {
  return modules.map(({ id, x, y, w, h }) => ({
    i: id,
    x,
    y,
    w,
    h,
    maxW: HOME_COLUMNS,
    maxH: HOME_MAX_ROWS,
  }));
}

export function fromGrid(
  modules: readonly HomeModuleSpec[],
  layout: Layout,
): HomeModuleSpec[] {
  const places = new Map(layout.map((item) => [item.i, item]));
  return readingOrder(
    modules.map((module) => {
      const { x, y, w, h } = places.get(module.id) ?? module;
      return { ...module, x, y, w, h };
    }),
  );
}

/** One step of a module's menu. Null when there is nowhere to go. */
export function arrange(
  modules: readonly HomeModuleSpec[],
  id: string,
  how: Arrangement,
): HomeModuleSpec[] | null {
  const module = modules.find((m) => m.id === id);
  if (!module) return null;
  const { x, y, w, h } = module;
  switch (how) {
    case "left":
      return x > 0 ? moved(modules, id, x - 1, y) : null;
    case "right":
      return x + w < HOME_COLUMNS ? moved(modules, id, x + 1, y) : null;
    case "up":
    case "down": {
      // Modules are packed upward, which takes a step back that does not get
      // past the next one: try further until it does.
      const step = how === "up" ? -1 : 1;
      const end = Math.max(...modules.map((m) => m.y + m.h));
      for (let to = y + step; to >= 0 && to <= end; to += step) {
        const next = moved(modules, id, x, to);
        const at = next.find((m) => m.id === id)!.y;
        if (Math.sign(at - y) === step) return next;
      }
      return null;
    }
    case "wider": {
      if (w === HOME_COLUMNS) return null;
      // At the right edge it makes room on its left first, so that it stays
      // in its row.
      const room =
        x + w < HOME_COLUMNS ? modules : moved(modules, id, x - 1, y);
      return resized(room, id, { w: w + 1 });
    }
    case "narrower":
      return w > 1 ? resized(modules, id, { w: w - 1 }) : null;
    case "taller":
      return h < HOME_MAX_ROWS ? resized(modules, id, { h: h + 1 }) : null;
    case "shorter":
      return h > 1 ? resized(modules, id, { h: h - 1 }) : null;
  }
}

/** With no gap above any, as the grid shows them: one is left where a module
 *  could not be read (parseHomeLayout). */
export function settled(modules: readonly HomeModuleSpec[]): HomeModuleSpec[] {
  return packed(modules, toGrid(modules));
}

export function removeModule(
  modules: readonly HomeModuleSpec[],
  id: string,
): HomeModuleSpec[] {
  return settled(modules.filter((m) => m.id !== id));
}

function packed(
  modules: readonly HomeModuleSpec[],
  layout: Layout,
): HomeModuleSpec[] {
  return fromGrid(modules, verticalCompactor.compact(layout, HOME_COLUMNS));
}

function moved(
  modules: readonly HomeModuleSpec[],
  id: string,
  x: number,
  y: number,
): HomeModuleSpec[] {
  const layout = cloneLayout(toGrid(modules));
  const item = layout.find((l) => l.i === id)!;
  return packed(
    modules,
    moveElement(layout, item, x, y, true, false, "vertical", HOME_COLUMNS),
  );
}

function resized(
  modules: readonly HomeModuleSpec[],
  id: string,
  change: Partial<Pick<LayoutItem, "w" | "h">>,
): HomeModuleSpec[] {
  return packed(
    modules,
    toGrid(modules).map((l) => (l.i === id ? { ...l, ...change } : l)),
  );
}

const FIRST_VIEWS: Partial<Record<HomeQueryId, HomeViewId>> = {
  suggestions: "wall",
  continue: "carousel",
  favorites: "carousel",
  // Known by its name more than by a picture.
  music: "list",
};

/** Adds a module of one cell, in the first free one. */
export function addModule(
  modules: readonly HomeModuleSpec[],
  query: HomeQueryId,
  id: string,
): HomeModuleSpec[] {
  const taken = (x: number, y: number) =>
    modules.some((m) => x >= m.x && x < m.x + m.w && y >= m.y && y < m.y + m.h);
  let cell = 0;
  const at = () => [cell % HOME_COLUMNS, Math.floor(cell / HOME_COLUMNS)];
  while (taken(at()[0], at()[1])) cell++;
  const [x, y] = at();
  const view = FIRST_VIEWS[query] ?? "grid";
  return readingOrder([...modules, { id, query, view, x, y, w: 1, h: 1 }]);
}

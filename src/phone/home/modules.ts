import type { HomeModuleSpec } from "@/home/modules";

const place = { x: 0, w: 4 };

/** Home on a phone: always these, one below the other. */
export const PHONE_MODULES: readonly HomeModuleSpec[] = [
  {
    id: "suggestions",
    query: "suggestions",
    view: "wall",
    ...place,
    y: 0,
    h: 2,
  },
  {
    id: "continue",
    query: "continue",
    view: "carousel",
    ...place,
    y: 2,
    h: 1,
  },
  {
    id: "favorites",
    query: "favorites",
    view: "carousel",
    ...place,
    y: 3,
    h: 1,
  },
  { id: "opened", query: "opened", view: "carousel", ...place, y: 4, h: 1 },
];

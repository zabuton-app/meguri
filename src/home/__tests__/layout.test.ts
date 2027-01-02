import { expect, describe, it } from "vitest";
import { DEFAULT_LAYOUT, type HomeModuleSpec } from "../modules";
import {
  addModule,
  arrange,
  fromGrid,
  readingOrder,
  toGrid,
  type Arrangement,
} from "../layout";

const show = (modules: readonly HomeModuleSpec[] | null) =>
  modules?.map((m) => `${m.id}@${m.x},${m.y} ${m.w}x${m.h}`) ?? null;
const act = (id: string, how: Arrangement) =>
  show(arrange(DEFAULT_LAYOUT, id, how));

describe("arranging a module", () => {
  it.each<[string, Arrangement, string[]]>([
    [
      "suggestions",
      "down",
      [
        "continue@0,0 2x1",
        "favorites@2,0 2x1",
        "suggestions@0,1 4x2",
        "opened@0,3 4x1",
      ],
    ],
    // Past the one above, which is two rows tall.
    [
      "opened",
      "up",
      [
        "suggestions@0,0 4x2",
        "opened@0,2 4x1",
        "continue@0,3 2x1",
        "favorites@2,3 2x1",
      ],
    ],
    [
      "favorites",
      "down",
      [
        "suggestions@0,0 4x2",
        "continue@0,2 2x1",
        "opened@0,3 4x1",
        "favorites@2,4 2x1",
      ],
    ],
    [
      "continue",
      "right",
      [
        "suggestions@0,0 4x2",
        "continue@1,2 2x1",
        "favorites@2,3 2x1",
        "opened@0,4 4x1",
      ],
    ],
    [
      "continue",
      "wider",
      [
        "suggestions@0,0 4x2",
        "continue@0,2 3x1",
        "favorites@2,3 2x1",
        "opened@0,4 4x1",
      ],
    ],
    // At the right edge there is only room to the left.
    [
      "favorites",
      "wider",
      [
        "suggestions@0,0 4x2",
        "favorites@1,2 3x1",
        "continue@0,3 2x1",
        "opened@0,4 4x1",
      ],
    ],
    [
      "suggestions",
      "narrower",
      [
        "suggestions@0,0 3x2",
        "continue@0,2 2x1",
        "favorites@2,2 2x1",
        "opened@0,3 4x1",
      ],
    ],
    [
      "continue",
      "taller",
      [
        "suggestions@0,0 4x2",
        "continue@0,2 2x2",
        "favorites@2,2 2x1",
        "opened@0,4 4x1",
      ],
    ],
  ])("%s %s", (id, how, expected) => {
    expect(act(id, how)).toEqual(expected);
  });

  it.each<[string, Arrangement]>([
    ["suggestions", "left"],
    ["suggestions", "right"],
    ["suggestions", "up"],
    ["suggestions", "wider"],
    ["continue", "shorter"],
    ["opened", "down"],
    ["gone", "up"],
  ])("%s %s changes nothing", (id, how) => {
    expect(act(id, how)).toBeNull();
  });

  it("reaches the top and the bottom step by step", () => {
    let modules: HomeModuleSpec[] = [...DEFAULT_LAYOUT];
    const walk = (how: Arrangement) => {
      for (let steps = 0; steps < 10; steps++) {
        const next = arrange(modules, "opened", how);
        if (!next) return;
        modules = next;
      }
      throw new Error("never stops");
    };
    walk("up");
    expect(modules[0].id).toBe("opened");
    walk("down");
    expect(modules[3].id).toBe("opened");
  });

  it("never changes what it is given", () => {
    const before = structuredClone(DEFAULT_LAYOUT);
    act("suggestions", "down");
    act("continue", "wider");
    addModule(DEFAULT_LAYOUT, "added", "n");
    readingOrder(DEFAULT_LAYOUT);
    expect(DEFAULT_LAYOUT).toEqual(before);
  });
});

describe("adding a module", () => {
  it("takes the first free place, or a new row", () => {
    const narrowed = arrange(DEFAULT_LAYOUT, "suggestions", "narrower")!;
    const added = (modules: readonly HomeModuleSpec[]) =>
      addModule(modules, "added", "n").find((m) => m.id === "n");
    expect(added(narrowed)).toEqual({
      id: "n",
      query: "added",
      view: "grid",
      x: 3,
      y: 0,
      w: 1,
      h: 1,
    });
    expect(added(DEFAULT_LAYOUT)).toMatchObject({ x: 0, y: 4 });
    expect(added([])).toMatchObject({ x: 0, y: 0 });
  });

  it("starts with a view that suits the query", () => {
    expect(
      (["suggestions", "music", "saved:x"] as const).map(
        (query) => addModule([], query, "n")[0].view,
      ),
    ).toEqual(["wall", "carousel", "grid"]);
  });
});

it("takes the places back from the grid, in reading order", () => {
  const moved = toGrid(DEFAULT_LAYOUT).map((item) =>
    item.i === "favorites"
      ? { ...item, x: 0, y: 0 }
      : { ...item, y: item.y + 1 },
  );
  expect(show(fromGrid(DEFAULT_LAYOUT, moved))).toEqual([
    "favorites@0,0 2x1",
    "suggestions@0,1 4x2",
    "continue@0,3 2x1",
    "opened@0,4 4x1",
  ]);
});

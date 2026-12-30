// The Codex pet format: one image with a row of 192×208 cells per animation.
// This holds the format's fixed table, which row stands in for each of the
// pet's states, and the check that an image is such a sheet.
import type { PetEntry } from "@/ipc/types";
import type { PetState } from "./petSprites";

export const CELL_WIDTH = 192;
export const CELL_HEIGHT = 208;
export const SHEET_COLUMNS = 8;
/** Transparent pixels under the feet of a standing pet, in every cell. */
export const FOOT_PADDING = 5;

/** Version 2 adds two rows of look directions, which are not used here. */
export type SheetRows = 9 | 11;

export interface SheetAnimation {
  row: number;
  /** The row's cells, in the order they are shown. */
  cols: readonly number[];
  /** How long each of them stays up (ms). */
  durations: readonly number[];
  /** Loop until the state changes; otherwise play through once. */
  loop: boolean;
}

type Row = Omit<SheetAnimation, "loop">;

/** A row whose frames all take `ms`, except the last. */
function evenRow(row: number, count: number, ms: number, lastMs: number): Row {
  const cols = Array.from({ length: count }, (_, i) => i);
  return {
    row,
    cols,
    durations: cols.map((i) => (i < count - 1 ? ms : lastMs)),
  };
}

// Frame counts and times are the format's own. They are not read off the
// image: some sheets have extra cells filled in.
const IDLE: Row = {
  row: 0,
  cols: [0, 1, 2, 3, 4, 5],
  durations: [280, 110, 110, 140, 140, 320],
};
const RUNNING_RIGHT = evenRow(1, 8, 120, 220);
const RUNNING_LEFT = evenRow(2, 8, 120, 220);
const WAVING = evenRow(3, 4, 140, 280);
const JUMPING = evenRow(4, 5, 140, 280);
const FAILED = evenRow(5, 8, 140, 240);
const WAITING = evenRow(6, 6, 150, 260);
/** Busy with a task, not running along: that is what the format calls it. */
const RUNNING = evenRow(7, 6, 120, 220);
const REVIEW = evenRow(8, 6, 150, 280);

const loop = (row: Row): SheetAnimation => ({ ...row, loop: true });
const once = (row: Row): SheetAnimation => ({ ...row, loop: false });
const cells = (row: Row, from: number, to: number): Row => ({
  row: row.row,
  cols: row.cols.slice(from, to),
  durations: row.durations.slice(from, to),
});

// The format has nine animations for the pet's sixteen states, so some of
// them borrow the closest one.
const ANIMATIONS: Readonly<Record<PetState, SheetAnimation>> = {
  idle: loop(IDLE),
  walk: loop(RUNNING_RIGHT),
  sleep: loop(cells(IDLE, 0, 1)),
  held: loop(cells(JUMPING, 2, 3)),
  fall: loop(cells(JUMPING, 2, 3)),
  land: once(cells(JUMPING, 3, 5)),
  hop: once(JUMPING),
  mouthOpen: loop(WAITING),
  beg: loop(WAVING),
  munch: once(RUNNING),
  headShake: once(FAILED),
  work: loop(RUNNING),
  cheer: once(WAVING),
  yum: once(JUMPING),
  lookAround: once(REVIEW),
  fold: once(WAVING),
};
const WALK_LEFT = loop(RUNNING_LEFT);

export function sheetAnimation(state: PetState, dir: -1 | 1): SheetAnimation {
  return state === "walk" && dir === -1 ? WALK_LEFT : ANIMATIONS[state];
}

/** How many rows a sheet of this size has; null if it is not a sheet. */
export function sheetRows(width: number, height: number): SheetRows | null {
  if (width !== CELL_WIDTH * SHEET_COLUMNS) return null;
  if (height === CELL_HEIGHT * 9) return 9;
  if (height === CELL_HEIGHT * 11) return 11;
  return null;
}

/** The pet's sheet on the local media server. */
export function petSheetUrl(mediaBase: string, pet: PetEntry): string {
  return `${mediaBase}/pets/${encodeURIComponent(pet.id)}/spritesheet?v=${pet.version}`;
}

/** Load a sheet and check its size. Rejects when it cannot be used. */
export async function loadPetSheet(url: string): Promise<SheetRows> {
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("the pet sheet did not load"));
    image.src = url;
  });
  // Before decoding: a small file can hold an image that takes gigabytes.
  const rows = sheetRows(image.naturalWidth, image.naturalHeight);
  if (!rows) {
    throw new Error(
      `not a pet sheet: ${image.naturalWidth}×${image.naturalHeight}`,
    );
  }
  await image.decode();
  return rows;
}

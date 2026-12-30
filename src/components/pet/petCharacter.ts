// Who the pet is: the zabuton, or a pet drawn from a Codex spritesheet.
import { PET_SIZE_SCALE, type PetSize } from "./petSize";
import { CELL_HEIGHT, CELL_WIDTH, type SheetRows } from "./petSheet";
import { PET_HEIGHT, PET_WIDTH } from "./petSprites";

/** The preference's value for the zabuton; any other is a PetEntry id. */
export const ZABUTON = "zabuton";

export interface SheetCharacter {
  id: string;
  name: string;
  url: string;
  rows: SheetRows;
}

export type PetCharacter = typeof ZABUTON | SheetCharacter;

/** The pet's box on screen, in CSS px. */
export interface PetBox {
  width: number;
  height: number;
  /**
   * What its movement is measured in (walking speed, the height of a hop): a
   * sprite pixel of the zabuton, and the same share of the width for others.
   */
  unit: number;
}

/**
 * Sheets are finely drawn, so they are shown larger than the zabuton: too
 * small, and the character can no longer be made out.
 */
const SHEET_SCALE: Readonly<Record<PetSize, number>> = {
  small: 3 / 8,
  medium: 1 / 2,
  large: 3 / 4,
};

export function petBox(character: PetCharacter, size: PetSize): PetBox {
  if (character === ZABUTON) {
    const unit = PET_SIZE_SCALE[size];
    return { width: PET_WIDTH * unit, height: PET_HEIGHT * unit, unit };
  }
  const width = CELL_WIDTH * SHEET_SCALE[size];
  return {
    width,
    height: CELL_HEIGHT * SHEET_SCALE[size],
    unit: width / PET_WIDTH,
  };
}

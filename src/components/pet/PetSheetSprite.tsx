// Draws one state of a pet that comes as a Codex spritesheet: the sheet is the
// background of a box one cell large, moved to the cell to show.
import type { PetBox, SheetCharacter } from "./petCharacter";
import {
  CELL_HEIGHT,
  FOOT_PADDING,
  SHEET_COLUMNS,
  sheetAnimation,
} from "./petSheet";
import type { PetState } from "./petSprites";
import { usePetFrames } from "./usePetFrames";

export interface PetSheetSpriteProps {
  character: SheetCharacter;
  box: PetBox;
  state: PetState;
  /** Walking direction: a sheet has a row for each. */
  dir: -1 | 1;
  paused: boolean;
  still: boolean;
  onDone: () => void;
}

/** Mount with a `key` that changes whenever the state (re)starts. */
export function PetSheetSprite({
  character,
  box: { width, height },
  state,
  dir,
  paused,
  still,
  onDone,
}: PetSheetSpriteProps) {
  const anim = sheetAnimation(state, dir);
  // Standing still, the first frame: a sheet's one-shots end where they began.
  const shown = usePetFrames(anim, { paused, still, stillFrame: 0, onDone });
  return (
    <span
      aria-hidden
      data-pet-state={state}
      data-pet-frame={shown}
      className="block"
      style={{
        width,
        height,
        backgroundImage: `url("${character.url}")`,
        backgroundSize: `${width * SHEET_COLUMNS}px ${height * character.rows}px`,
        backgroundPosition: `${-anim.cols[shown] * width}px ${-anim.row * height}px`,
        transform: `translateY(${(FOOT_PADDING * height) / CELL_HEIGHT}px)`,
      }}
    />
  );
}

import type { IBattlefieldOrigin } from '@/types/battlefield/Battlefield';
import type { IImportedBoard, TerrainPreset } from '@/types/encounter';

import { titleWords } from '@/utils/formatting/titleWords';
import { originOf } from '@/utils/gameplay/battlefield/origin';

/**
 * A board in words: a generated map while `origin` still matches its hexes,
 * else a MegaMek board.
 */
export function boardWords(
  board: IImportedBoard,
  origin?: IBattlefieldOrigin | null,
): string {
  const generated = origin && originOf(board, origin);
  return generated
    ? `Generated Map ${generated.recipe.seed}`
    : `MegaMek Board ${board.name}`;
}

/** A match's map among its settings; nothing for open ground. */
export const terrainSummary = ({
  terrain,
  board,
}: {
  readonly terrain?: TerrainPreset;
  readonly board?: Pick<IImportedBoard, 'name'> | null;
}): string | undefined => {
  // A lobby has no origin, so a board is called by its name only.
  if (board) return board.name;
  return terrain && `${titleWords(terrain)} Terrain`;
};

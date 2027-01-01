import type { IBattlefieldOrigin } from '@/types/battlefield/Battlefield';
import type {
  IImportedBoard,
  IMapConfiguration,
  TerrainPreset,
} from '@/types/encounter';

import { titleWords } from '@/utils/formatting/titleWords';
import {
  generatedMapName,
  isGeneratedBoard,
  originOf,
} from '@/utils/gameplay/battlefield/origin';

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
    ? generatedMapName(generated.recipe.seed)
    : `MegaMek Board ${board.name}`;
}

/** The map settings that decide the ground of a battle. */
type GroundSettings = Pick<
  IMapConfiguration,
  'board' | 'origin' | 'boardError'
>;

/** An encounter's ground in words: an unusable board, its board or its preset. */
export function mapGroundWords({
  terrain,
  board,
  origin,
  boardError,
}: GroundSettings & Pick<IMapConfiguration, 'terrain'>): string {
  if (boardError) return 'Unusable Board';
  return board ? boardWords(board, origin) : titleWords(terrain);
}

/**
 * What putting a generated scenario's map on an encounter takes away, or
 * nothing where no board is stored.
 */
export function replacedMapWords({
  board,
  origin,
  boardError,
}: GroundSettings): string | undefined {
  if (!board && !boardError) return undefined;
  return isGeneratedBoard({ board, origin })
    ? 'This replaces the generated map.'
    : 'This replaces the loaded board.';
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

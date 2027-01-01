/** A generated map in the form of a loaded board. */
import type { IImportedBoard } from '@/types/encounter';

import { type IHexTerrain, TerrainType } from '@/types/gameplay/TerrainTypes';
import { type IBoardSize, storedSize } from '@/utils/gameplay/boardShape';

/**
 * The hexes as a board that is stored and checked like an imported one. Plain
 * clear hexes of level 0 are left out, as a board's missing hexes are those.
 */
export const asImportedBoard = (
  hexes: readonly IHexTerrain[],
  size: IBoardSize,
  name: string,
): IImportedBoard => ({
  name,
  ...storedSize(size),
  width: 2 * (size.halfWidth ?? size.radius) + 1,
  height: 2 * size.radius + 1,
  hexesOutside: 0,
  hexes: hexes.filter(
    ({ elevation, features }) =>
      elevation !== 0 ||
      features.some(({ type }) => type !== TerrainType.Clear),
  ),
  leftOut: [],
  simplified: [],
});

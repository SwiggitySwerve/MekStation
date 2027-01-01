/** The generated valley 773832 as an encounter stores it, for the tests. */
import type { IBattlefieldOrigin } from '@/types/battlefield/Battlefield';
import type { IImportedBoard } from '@/types/encounter';

import { hexagonOf } from '@/utils/gameplay/boardShape';

import { asImportedBoard } from '../asBoard';
import { generateBattlefield } from '../generate';
import { generatedMapName, hashHexes } from '../origin';
import { TRIAL_SITES } from '../trialSites';

export function savedValley(): {
  readonly board: IImportedBoard;
  readonly origin: IBattlefieldOrigin;
} {
  const result = generateBattlefield({
    site: TRIAL_SITES.valley!.river!,
    seed: 773832,
    radius: 17,
  });
  if (!result.ok) throw new Error('The valley could not be made');
  const { recipe, hexes } = result.battlefield;
  // Through JSON, as a stored board is read.
  const board = JSON.parse(
    JSON.stringify(
      asImportedBoard(hexes, hexagonOf(17), generatedMapName(recipe.seed)),
    ),
  ) as IImportedBoard;
  return { board, origin: { recipe, hexesHash: hashHexes(board) } };
}

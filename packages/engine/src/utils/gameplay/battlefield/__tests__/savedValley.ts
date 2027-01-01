/** Generated valleys as an encounter stores them, for the tests. */
import type {
  IBattlefieldOrigin,
  IBattlefieldRecipe,
} from '@/types/battlefield/Battlefield';
import type { IImportedBoard } from '@/types/encounter';

import { hexagonOf } from '@/utils/gameplay/boardShape';

import { asImportedBoard } from '../asBoard';
import { generateBattlefield } from '../generate';
import { generatedMapName, hashHexes } from '../origin';
import { TRIAL_SITES } from './trialSites';

/** Valley 773832, or another. */
export function savedValley(
  seed = 773832,
  radius: IBattlefieldRecipe['radius'] = 17,
): {
  readonly board: IImportedBoard;
  readonly origin: IBattlefieldOrigin;
} {
  const result = generateBattlefield({
    site: TRIAL_SITES.valley!.river!,
    seed,
    radius,
  });
  if (!result.ok) throw new Error('The valley could not be made');
  const { recipe, hexes } = result.battlefield;
  // Through JSON, as a stored board is read.
  const board = JSON.parse(
    JSON.stringify(
      asImportedBoard(hexes, hexagonOf(radius), generatedMapName(recipe.seed)),
    ),
  ) as IImportedBoard;
  return { board, origin: { recipe, hexesHash: hashHexes(board) } };
}

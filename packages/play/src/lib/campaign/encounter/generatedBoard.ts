/**
 * Makes the stored board of a generated map. `missionBoard.ts` loads this file,
 * and the generator with it, when a battle needs a map.
 */
import type {
  BattlefieldRadius,
  IBattlefieldOrigin,
} from '@/types/battlefield/Battlefield';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';
import type { IImportedBoard } from '@/types/encounter';
import type { EncounterMission } from '@/types/scenario/BattleMission';

import { toCanonicalJson } from '@/utils/events/hashUtils';
import { asImportedBoard } from '@/utils/gameplay/battlefield/asBoard';
import { startRowsOf } from '@/utils/gameplay/battlefield/crossing';
import {
  GENERATOR_VERSION,
  generateBattlefield,
} from '@/utils/gameplay/battlefield/generate';
import {
  generatedMapName,
  hashHexes,
  originOf,
} from '@/utils/gameplay/battlefield/origin';
import { generatorNeeds } from '@/utils/gameplay/battlefield/prepare';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { convoyDeployRow } from '@/utils/gameplay/convoy/convoy';
import { hiddenDeployRow } from '@/utils/gameplay/hiddenDeployRow';

export { GENERATOR_VERSION, originOf };

/** How many numbers are tried: at most 1 in 1,000 gives no map. */
const NUMBERS = 4;

export interface IGeneratedBoard {
  readonly board: IImportedBoard;
  /** Its recipe holds the number really used. */
  readonly origin: IBattlefieldOrigin;
}

/** Whether `board` is, hex for hex, a map `generatedBoard` made of this site. */
export function isMapOfSite(
  board: IImportedBoard,
  origin: IBattlefieldOrigin,
  { profile, seed }: { readonly profile: ISiteProfile; readonly seed: number },
): boolean {
  const recipe = originOf(board, origin)?.recipe;
  return (
    !!recipe &&
    (recipe.seed - seed) >>> 0 < NUMBERS &&
    toCanonicalJson(recipe.site) === toCanonicalJson(profile)
  );
}

/**
 * The map of a site for the rows this battle starts on and its convoy. When the
 * number gives none it is the next number that does, up to three further on;
 * undefined when none of them does.
 */
export function generatedBoard({
  site,
  seed,
  radius,
  mission,
  hidden = false,
}: {
  readonly site: ISiteProfile;
  readonly seed: number;
  readonly radius: BattlefieldRadius;
  readonly mission?: EncounterMission;
  /** The sides may not see each other, and so start further apart. */
  readonly hidden?: boolean;
}): IGeneratedBoard | undefined {
  const size = hexagonOf(radius);
  const rows = startRowsOf(
    size,
    hidden ? hiddenDeployRow(radius) : convoyDeployRow(mission, radius),
  );
  for (let next = 0; next < NUMBERS; next += 1) {
    const made = generateBattlefield(
      // After the largest number comes 0.
      { site, seed: (seed + next) >>> 0, radius },
      generatorNeeds({ mission, rows }),
    );
    if (!made.ok) continue;
    const { recipe, hexes } = made.battlefield;
    const board = asImportedBoard(hexes, size, generatedMapName(recipe.seed));
    return { board, origin: { recipe, hexesHash: hashHexes(board) } };
  }
  return undefined;
}

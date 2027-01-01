/**
 * Makes the stored board of a generated map. `missionBoard.ts` loads this file,
 * and the generator with it, when a battle needs a map.
 */
import type { BattlefieldRadius } from '@/types/battlefield/Battlefield';
import type { ISiteProfile } from '@/types/battlefield/SiteProfile';
import type { EncounterMission } from '@/types/scenario/BattleMission';

import {
  GENERATOR_VERSION,
  generateBattlefield,
} from '@/utils/gameplay/battlefield/generate';
import {
  type IStoredMap,
  originOf,
  storedMapOf,
} from '@/utils/gameplay/battlefield/origin';
import { encounterNeeds } from '@/utils/gameplay/battlefield/prepare';

export { GENERATOR_VERSION, originOf };

/** How many numbers are tried: at most 1 in 1,000 gives no map. */
const NUMBERS = 4;

/** The recipe of its origin holds the number really used. */
export interface IGeneratedBoard extends IStoredMap {
  /** The site's settlement did not fit, so the map has none. */
  readonly settlementDropped?: true;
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
  hidden,
}: {
  readonly site: ISiteProfile;
  readonly seed: number;
  readonly radius: BattlefieldRadius;
  readonly mission?: EncounterMission;
  /** The sides may not see each other, and so start further apart. */
  readonly hidden?: boolean;
}): IGeneratedBoard | undefined {
  const needs = encounterNeeds(radius, { mission, hidden });
  for (let next = 0; next < NUMBERS; next += 1) {
    const made = generateBattlefield(
      // After the largest number comes 0.
      { site, seed: (seed + next) >>> 0, radius },
      needs,
    );
    if (!made.ok) continue;
    const { battlefield } = made;
    return {
      ...storedMapOf(battlefield),
      ...(battlefield.settlementDropped && { settlementDropped: true }),
    };
  }
  return undefined;
}

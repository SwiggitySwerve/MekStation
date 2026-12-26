import type { IContract } from '@/types/campaign/Mission';
import type { IEnvironmentalConditions } from '@/types/gameplay';

import { describePlanetConditions } from '@/constants/scenario/battleConditions';
import { starMap } from '@/lib/starmap/starMap';

import { battleConditionsOf } from '../encounter/buildEncounterFromScenario';
import { contractPlanetConditions } from '../scenario/scenarioConditions';

export type PlanetConditions = Pick<
  IEnvironmentalConditions,
  'gravity' | 'atmosphere' | 'taint' | 'taintKind' | 'temperature'
>;

/** A planet's gravity and air in words, ordinary ones too. */
export const planetWords = (conditions: PlanetConditions): string =>
  describePlanetConditions(conditions) || 'Normal Gravity and Air';

/**
 * Where a contract is fought: the system's name, and the gravity, air and
 * temperature its battles take from the planet. Needs the star map (loadStarMap).
 */
export function contractPlanet(
  { systemId }: Pick<IContract, 'systemId'>,
  date: Date,
): { readonly name: string; readonly conditions: PlanetConditions } {
  const map = starMap();
  const id = map.resolveId(systemId);
  const { gravity, atmosphere, taint, taintKind, temperature } =
    battleConditionsOf(contractPlanetConditions({ systemId }, date));
  return {
    name: (id && map.findSystem(id, date)?.name) ?? systemId,
    conditions: {
      gravity,
      atmosphere,
      ...(taint && { taint }),
      ...(taintKind && { taintKind }),
      temperature,
    },
  };
}

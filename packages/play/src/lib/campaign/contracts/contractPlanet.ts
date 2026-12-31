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

/** What a briefing adds where the battle's air is not the source's. */
export const AIR_ASSUMED = 'Air Not Recorded, Assumed';

/** A planet's gravity and air in words, ordinary ones too. */
export const planetWords = (
  conditions: PlanetConditions,
  airAssumed?: boolean,
): string =>
  [
    describePlanetConditions(conditions) || 'Normal Gravity and Air',
    ...(airAssumed ? [AIR_ASSUMED] : []),
  ].join(', ');

/** Whether nobody recorded the air of a contract's planet. Needs loadStarMap. */
export function isAirAssumed(systemId: string, date: Date): boolean {
  const id = starMap().resolveId(systemId);
  return !!id && !!starMap().planetOn(id, date).airUnrecorded;
}

/**
 * Where a contract is fought: the system's name, and the gravity, air and
 * temperature its battles take from the planet; `airAssumed` where nobody
 * recorded the air. Needs the star map (loadStarMap).
 */
export function contractPlanet(
  { systemId }: Pick<IContract, 'systemId'>,
  date: Date,
): {
  readonly name: string;
  readonly conditions: PlanetConditions;
  readonly airAssumed?: true;
} {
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
    ...(isAirAssumed(systemId, date) && { airAssumed: true }),
  };
}

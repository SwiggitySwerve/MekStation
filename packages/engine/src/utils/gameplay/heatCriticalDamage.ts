import type { CombatLocation } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { getMaxTechHeatCriticalDamageAvoidTN } from '@/constants/heat';
import { GamePhase } from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import type { D6Roller } from './diceTypes';

import { appendPhysicalCriticalChecks } from './gameSessionPhysicalCriticals';

const MAXTECH_HEAT_CRITICAL_LOCATIONS: readonly CombatLocation[] = [
  'head',
  'center_torso',
  'right_torso',
  'left_torso',
  'right_arm',
  'left_arm',
  'right_leg',
  'left_leg',
];

export function getMaxTechHeatCriticalLocation(
  locationIndex: number,
): CombatLocation {
  const normalizedIndex =
    ((Math.trunc(locationIndex) % MAXTECH_HEAT_CRITICAL_LOCATIONS.length) +
      MAXTECH_HEAT_CRITICAL_LOCATIONS.length) %
    MAXTECH_HEAT_CRITICAL_LOCATIONS.length;
  return itemAt(MAXTECH_HEAT_CRITICAL_LOCATIONS, normalizedIndex);
}

/**
 * Roll for the critical hit of the advanced heat scale, and append what it does
 * to the unit's own slots: one hit in a random location, as from any other
 * cause (MegaMek 48fcb2f64 HeatResolver.java:938-960, `oneCriticalEntity`).
 */
export function appendMaxTechHeatCritical<Log extends ICombatLog>(
  session: Log,
  options: {
    readonly unitId: string;
    readonly heat: number;
    readonly d6Roller: D6Roller;
    readonly locationIndexRoller: () => number;
    readonly targetNumberModifier?: number;
  },
): Log {
  const { d6Roller, heat, unitId } = options;
  const targetNumber = getMaxTechHeatCriticalDamageAvoidTN(
    heat,
    options.targetNumberModifier ?? 0,
  );

  if (targetNumber <= 0 || d6Roller() + d6Roller() >= targetNumber) {
    return session;
  }

  return appendPhysicalCriticalChecks(session, {
    unitId,
    sourceUnitId: unitId,
    locations: [getMaxTechHeatCriticalLocation(options.locationIndexRoller())],
    hits: 1,
    d6Roller,
    phase: GamePhase.Heat,
  });
}

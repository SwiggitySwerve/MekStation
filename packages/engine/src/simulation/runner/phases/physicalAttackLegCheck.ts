import type { IGameState } from '@/types/gameplay';

import { legAttackCriticalModifier } from '@/utils/gameplay/gameSessionPhysicalDamageEvents';
import { entryAt } from '@/utils/indexed';

import type { PhysicalAttackResolutionOptions } from './physicalAttackResolutionTypes';

import { applyPhysicalCriticalHits } from './physicalAttackDamage';

/**
 * A leg attack that hits rolls for criticals in the leg whatever its armor did
 * (LegAttackHandler.java:146-153). A leg the damage took off has none left.
 */
export function applyLegAttackCheck(
  options: PhysicalAttackResolutionOptions,
): IGameState {
  const { attackType, result, state, target, unitId } = options;
  const location = result.hitLocation;
  if (attackType !== 'leg-attack' || !result.hit || !location) return state;
  const unit = entryAt(state.units, target.id);
  if (unit.destroyedLocations.includes(location)) return state;
  return applyPhysicalCriticalHits({
    state,
    events: options.events,
    gameId: options.gameId,
    unitId: target.id,
    sourceUnitId: unitId,
    locations: [location],
    rollNumber: true,
    criticalHitModifier: legAttackCriticalModifier(
      state.units[unitId],
      unit,
      location,
    ),
    d6Roller: options.d6Roller,
    optionalRules: options.optionalRules,
    manifestsByUnit: options.manifestsByUnit,
  });
}

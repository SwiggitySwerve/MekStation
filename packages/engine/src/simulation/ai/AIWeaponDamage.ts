import { averageHitDamage } from '@/utils/gameplay/damage/targetHeat';

import type { IAIUnitState, IWeapon } from './types';

/** What one hit of the weapon does to this target on average. */
export function damageAgainst(weapon: IWeapon, target: IAIUnitState): number {
  return averageHitDamage(weapon, {
    unitType: target.unitType,
    combatState: target.estimatedShotContext?.terrainUnit?.combatState,
  });
}

import { averageHitDamage } from '@/utils/gameplay/damage/targetHeat';
import { damageThroughBlueShield } from '@/utils/gameplay/gameState/switchedEquipmentState';

import type { IAIUnitState, IWeapon } from './types';

/** What one hit of the weapon does to this target on average. */
export function damageAgainst(weapon: IWeapon, target: IAIUnitState): number {
  const damage = damageThroughBlueShield(
    weapon.damage,
    weapon.name,
    target.blueShieldActive === true,
  );
  return averageHitDamage(
    { ...weapon, damage },
    {
      unitType: target.unitType,
      combatState: target.estimatedShotContext?.terrainUnit?.combatState,
    },
  );
}

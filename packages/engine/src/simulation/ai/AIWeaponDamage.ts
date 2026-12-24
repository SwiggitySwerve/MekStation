import { averageHitDamage } from '@/utils/gameplay/damage/targetHeat';
import { damageThroughBlueShield } from '@/utils/gameplay/gameState/switchedEquipmentState';
import { averageSmallUnitDamage } from '@/utils/gameplay/smallUnitFire';

import type { IAIUnitState, IWeapon } from './types';

/** What one hit of the weapon does to this target on average. */
export function damageAgainst(weapon: IWeapon, target: IAIUnitState): number {
  const damage = damageThroughBlueShield(
    weapon.damage,
    weapon.name,
    target.blueShieldActive === true,
  );
  const combatState = target.estimatedShotContext?.terrainUnit?.combatState;
  // How many of a squad's or platoon's own weapons hit is not known here.
  const onPlatoon = weapon.smallUnit
    ? undefined
    : averageSmallUnitDamage({
        attacker: {},
        target: { combatState },
        facts: undefined,
        weapon,
        shotsFired: 1,
        clusterRound: false,
        distance: 0,
      });
  return (
    onPlatoon ??
    averageHitDamage(
      { ...weapon, damage },
      { unitType: target.unitType, combatState },
    )
  );
}

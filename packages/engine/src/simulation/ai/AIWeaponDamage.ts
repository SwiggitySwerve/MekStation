import { missileRackSize } from '@/utils/gameplay/clusterWeapons/missileRack';
import { isImprovedATM } from '@/utils/gameplay/clusterWeapons/streak';
import { expectedClusterHits } from '@/utils/gameplay/damage/expectedDamage';
import { averageHitDamage } from '@/utils/gameplay/damage/targetHeat';
import { damageThroughBlueShield } from '@/utils/gameplay/gameState/switchedEquipmentState';
import { averageSmallUnitDamage } from '@/utils/gameplay/smallUnitFire';

import type { IAIUnitState, IWeapon } from './types';

/**
 * The damage of the missiles that are expected to land. An improved ATM fired
 * indirectly has no lock and rolls on the cluster table (CLIATMHandler.java:
 * 505-511, MegaMek 48fcb2f64a1b); every other weapon keeps its full damage.
 */
function landedDamage(
  weapon: IWeapon,
  targetId: string,
  attacker: Pick<IAIUnitState, 'sightByTarget'> | undefined,
): number {
  const indirect = attacker?.sightByTarget?.get(targetId)?.indirect;
  if (!indirect?.has(weapon.id) || !isImprovedATM(weapon.id, weapon.name))
    return weapon.damage;
  const rack = missileRackSize(weapon.id, weapon.name);
  const hits = rack === undefined ? undefined : expectedClusterHits[rack];
  return rack === undefined || hits === undefined
    ? weapon.damage
    : (weapon.damage * hits) / rack;
}

/**
 * What one hit of the weapon does to this target on average. `attacker` says
 * which of its weapons fire indirectly at the target.
 */
export function damageAgainst(
  weapon: IWeapon,
  target: IAIUnitState,
  attacker?: Pick<IAIUnitState, 'sightByTarget'>,
): number {
  const damage = damageThroughBlueShield(
    landedDamage(weapon, target.unitId, attacker),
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

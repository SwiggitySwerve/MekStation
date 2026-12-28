import { findAvailableAmmoBin } from '@/utils/gameplay/ammoTracking/state';
import { selectedAmmoWeaponType } from '@/utils/gameplay/ammoTracking/weapons';
import {
  ANTI_ARMOR_CLUSTER_MODIFIER,
  ANTI_ARMOR_MISSILE_DAMAGE,
  antiArmorPlatoonPoints,
  antiArmorRaisesDamage,
  isAntiArmorBin,
} from '@/utils/gameplay/antiArmorMissiles';
import { missileRackSize } from '@/utils/gameplay/clusterWeapons/missileRack';
import { averageThroughShelter } from '@/utils/gameplay/clusterWeapons/projectileDamage';
import { isImprovedATM } from '@/utils/gameplay/clusterWeapons/streak';
import {
  expectedClusterHits,
  expectedClusterHitsForSize,
} from '@/utils/gameplay/damage/expectedDamage';
import { damagePastHalvingArmor } from '@/utils/gameplay/damage/specialArmor';
import {
  averageHitDamage,
  infernoDamage,
} from '@/utils/gameplay/damage/targetHeat';
import { damageThroughBlueShield } from '@/utils/gameplay/gameState/switchedEquipmentState';
import { averageSmallUnitDamage } from '@/utils/gameplay/smallUnitFire';
import { shockWorth } from '@/utils/gameplay/tasers';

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

/** The bin this weapon draws from now. */
const roundOf = (
  weapon: IWeapon,
  attacker: Pick<IAIUnitState, 'ammoState'> | undefined,
) =>
  findAvailableAmmoBin(
    attacker?.ammoState ?? {},
    selectedAmmoWeaponType(weapon),
    weapon.id,
  );

/**
 * How much anti-armor rounds in the bin this weapon draws from change its
 * damage: fewer missiles land, and each does 3 instead of 2 to the locations
 * whose armor the acid eats. 1 for any other rounds.
 */
function antiArmorShare(
  weapon: IWeapon,
  target: IAIUnitState,
  attacker: Pick<IAIUnitState, 'ammoState'> | undefined,
): number {
  const rack = missileRackSize(weapon.id, weapon.name);
  const bin = roundOf(weapon, attacker);
  if (rack === undefined || !isAntiArmorBin(bin)) return 1;
  const landed =
    expectedClusterHitsForSize(rack, ANTI_ARMOR_CLUSTER_MODIFIER) /
    expectedClusterHitsForSize(rack, 0);
  const armor = Object.values(
    target.estimatedShotContext?.unit?.armorTypeByLocation ?? {},
  );
  const eaten = armor.filter((type) => antiArmorRaisesDamage(type)).length;
  const perMissile = ANTI_ARMOR_MISSILE_DAMAGE / 2 - 1;
  return (
    landed * (1 + (armor.length ? (perMissile * eaten) / armor.length : 0))
  );
}

/**
 * What one hit of the weapon does to this target on average, a taser's shock
 * included. `attacker` says
 * which of its weapons fire indirectly at the target and what they are loaded
 * with.
 */
export function damageAgainst(
  weapon: IWeapon,
  target: IAIUnitState,
  attacker?: Pick<IAIUnitState, 'sightByTarget' | 'ammoState'>,
): number {
  const share = antiArmorShare(weapon, target, attacker);
  const shelter = attacker?.sightByTarget?.get(target.unitId)?.shelter ?? 0;
  const damage = damageThroughBlueShield(
    landedDamage(weapon, target.unitId, attacker) * share,
    weapon.name,
    target.blueShieldActive === true,
  );
  const combatState = target.estimatedShotContext?.terrainUnit?.combatState;
  const unit = target.estimatedShotContext?.unit;
  const struck = { ...unit, combatState };
  // Heat and burned vehicles stay worth the damage of ordinary missiles.
  if (combatState?.kind === 'platoon') {
    const burned = infernoDamage(weapon, { combatState }, attacker?.ammoState);
    if (burned !== undefined) return burned;
  }
  // How many of a squad's or platoon's own weapons hit is not known here.
  const onPlatoon = weapon.smallUnit
    ? undefined
    : averageSmallUnitDamage(
        {
          attacker: {},
          target: struck,
          facts: undefined,
          weapon,
          round: roundOf(weapon, attacker),
          shotsFired: 1,
          clusterRound: false,
          distance: 0,
        },
        shelter,
      );
  if (onPlatoon !== undefined && share !== 1)
    return antiArmorPlatoonPoints(onPlatoon);
  return (
    onPlatoon ??
    (unit ? shockWorth(weapon, unit) : 0) +
      averageThroughShelter(
        weapon,
        weapon.damage,
        undefined,
        averageHitDamage(
          { ...weapon, damage },
          { unitType: target.unitType, combatState },
        ),
        shelter,
        damagePastHalvingArmor(
          struck,
          weapon,
          roundOf(weapon, attacker),
          weapon.smallUnit,
        ),
      )
  );
}

import type { WeaponFireMode } from '@/types/gameplay';

import { shotsOfMode } from '../autocannonModes';
import { weaponTypeText } from '../weaponTypeText';
import { ATM_GROUPS_OF_SIX } from './atmGroups';
import {
  clusterRackSize,
  isSilverBulletGauss,
  machineGunArraySize,
} from './missileRack';

/**
 * Hydrated missile weapons carry the whole launcher's damage in
 * `IWeapon.damage` (LRM 16 = 16, SRM 6 = 12). This converts that total to the
 * damage of the projectiles that landed. Inputs that are already damage per hit
 * (`damagePerHit`, `damagePerMissile`) must not pass through it.
 */
export function damageForProjectiles(
  totalDamage: number,
  rackSize: number,
  landedProjectiles: number,
): number {
  return (totalDamage / rackSize) * landedProjectiles;
}

/**
 * ATM damage points per hit location, whatever the round: 5 in Total Warfare
 * (TWRulesWeapons.java:65), 6 by the Core rule (CoreRulesWeapons.java:62). An
 * improved ATM's handler is an ATM's (CLIATMHandler.java).
 */
function atmGroupDamage(optionalRules: readonly string[] | undefined): number {
  return optionalRules?.includes(ATM_GROUPS_OF_SIX) ? 6 : 5;
}

/**
 * What is left of a shot's average `damage` once a building takes `absorption`
 * off each group that strikes on its own, and the target's armor counts what
 * `pastArmor` leaves of the rest: a group of a rack, a shell of a burst or a
 * pellet of a cluster round. `listed` is what one shot of the weapon does.
 */
export function averageThroughShelter(
  weapon: { readonly id: string; readonly name: string },
  listed: number,
  mode: WeaponFireMode | undefined,
  damage: number,
  absorption: number,
  pastArmor?: (group: number) => number,
): number {
  if ((absorption === 0 && !pastArmor) || !(damage > 0)) return damage;
  const left = (group: number) => {
    const sheltered = Math.max(0, group - absorption);
    return pastArmor ? pastArmor(sheltered) : sheltered;
  };
  const rack = clusterRackSize(weapon.id, weapon.name);
  if (rack !== undefined && mode !== 'Cluster')
    return projectileDamageGroups({
      weaponId: weapon.id,
      weaponName: weapon.name,
      perProjectile: listed / rack,
      landedDamage: damage,
      optionalRules: undefined,
    }).reduce((sum, group) => sum + left(group), 0);
  const group =
    mode === 'Cluster' ? 1 : shotsOfMode(mode) > 1 ? listed : damage;
  return (damage * left(group)) / group;
}

/** Projectiles of one damage point that hit a location together. */
const PROJECTILES_PER_GROUP = 5;

/**
 * Damage of each group of projectiles that strikes its own location. MegaMek
 * 48fcb2f64: LRM, MRM, rocket, Streak LRM and Hyper-Assault Gauss projectiles
 * land in fives (MissileWeaponHandler.java:303, HAGWeaponHandler.java,
 * StreakLRMHandler.java:90); SRMs and mortar shells, which do two points, land one by
 * one (SRMHandler.java:82, StreakHandler.java:92, WeaponHandler.java:599); an ATM salvo is split by damage
 * (ATMHandler.java:123-125); the guns of an array all hit one location
 * (MGAWeaponHandler.java:178-184), and Silver Bullet pellets each find
 * their own (LBXHandler.java, WeaponHandler.calculateNumCluster).
 */
export function projectileDamageGroups(input: {
  readonly weaponId: string;
  readonly weaponName: string;
  readonly perProjectile: number;
  readonly landedDamage: number;
  readonly optionalRules: readonly string[] | undefined;
}): readonly number[] {
  const { landedDamage, perProjectile } = input;
  if (machineGunArraySize(input.weaponId, input.weaponName) !== undefined) {
    return [landedDamage];
  }
  let groupDamage = perProjectile * PROJECTILES_PER_GROUP;
  if (/atm/i.test(weaponTypeText(input.weaponId, input.weaponName))) {
    groupDamage = atmGroupDamage(input.optionalRules);
  } else if (
    perProjectile > 1 ||
    isSilverBulletGauss(input.weaponId, input.weaponName)
  ) {
    groupDamage = perProjectile;
  }
  if (!(landedDamage > 0)) return [landedDamage];
  return Array.from(
    { length: Math.ceil(landedDamage / groupDamage) },
    (_, index) => Math.min(groupDamage, landedDamage - index * groupDamage),
  );
}

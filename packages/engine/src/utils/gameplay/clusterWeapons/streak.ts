/**
 * Streak Weapons
 * Streak missile detection and attack resolution.
 *
 * @spec openspec/changes/add-combat-resolution/specs/combat-resolution/spec.md
 */

import { FiringArc } from '@/types/gameplay';
import { IClusterResult, IWeaponAttack, IDiceRoll } from '@/types/gameplay';

import { weaponTypeText } from '../weaponTypeText';
import { determineClusterHitLocations } from './resolution';

/**
 * Check if a weapon locks on as a Streak does: a Streak launcher, or the
 * improved ATM (CLIATMHandler.java:412-466, MegaMek 48fcb2f64a1b).
 * Streak missiles either all hit or none hit (no cluster roll needed).
 */
export function isStreakWeapon(weaponId: string): boolean {
  return /streak|\biatm\b|^iatm/i.test(weaponId);
}

/** True for a Streak mount. */
export function isStreakLauncher(
  weaponId: string,
  weaponName: string,
): boolean {
  return isStreakWeapon(weaponTypeText(weaponId, weaponName));
}

/**
 * Whether a missed shot still uses its round and makes its heat. A Streak
 * launcher that fails to lock on does not fire, so it does neither (MegaMek
 * 48fcb2f64 StreakHandler.java:160 useAmmo, :195 addHeat).
 */
export function missSpendsAmmoAndHeat(
  weaponId: string,
  weaponName: string,
): boolean {
  return !isStreakLauncher(weaponId, weaponName);
}

/**
 * Resolve a Streak missile attack.
 * All missiles hit the same location for Streak-2/4/6.
 */
export function resolveStreakAttack(
  weapon: IWeaponAttack,
  arc: FiringArc,
): IClusterResult {
  if (!weapon.clusterSize) {
    throw new Error(`Weapon ${weapon.weaponName} has no cluster size`);
  }

  // All missiles hit
  const hitsScored = weapon.clusterSize;
  const damagePerHit = weapon.damage;
  const totalDamage = hitsScored * damagePerHit;

  // For Streak, determine locations (each missile still rolls separately)
  const hitDistribution = determineClusterHitLocations(
    arc,
    hitsScored,
    damagePerHit,
  );

  // Create a "perfect" cluster roll (showing all hit)
  const clusterRoll: IDiceRoll = {
    dice: [6, 6],
    total: 12, // Max roll
    isSnakeEyes: false,
    isBoxcars: true,
  };

  return {
    weapon,
    clusterRoll,
    hitsScored,
    damagePerHit,
    totalDamage,
    hitDistribution,
  };
}

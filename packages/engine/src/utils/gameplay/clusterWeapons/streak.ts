/**
 * Streak Weapons
 * Streak missile detection and attack resolution.
 */

import type { FiringArc } from '@/types/gameplay';
import type {
  IClusterResult,
  IWeaponAttack,
  IDiceRoll,
} from '@/types/gameplay';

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

/** True for an improved ATM, by either of its catalog names. */
export function isImprovedATM(weaponId: string, weaponName?: string): boolean {
  return /\biatm|improved[\s-]atm/i.test(weaponTypeText(weaponId, weaponName));
}

/**
 * Whether a missed shot still uses its round and makes its heat. A Streak
 * launcher that fails to lock on does not fire, so it does neither (MegaMek
 * 48fcb2f64 StreakHandler.java:160 useAmmo, :195 addHeat). An improved ATM
 * fired indirectly has no lock and spends both (CLIATMHandler.java:429-511).
 */
export function missSpendsAmmoAndHeat(
  weaponId: string,
  weaponName: string,
  mode?: string,
): boolean {
  return (
    (mode === 'Indirect' && isImprovedATM(weaponId, weaponName)) ||
    !isStreakLauncher(weaponId, weaponName)
  );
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

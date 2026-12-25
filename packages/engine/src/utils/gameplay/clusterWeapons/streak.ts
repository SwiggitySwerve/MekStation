/**
 * Streak Weapons
 * Streak missile detection and what a missed lock spends.
 */

import { weaponTypeText } from '../weaponTypeText';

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

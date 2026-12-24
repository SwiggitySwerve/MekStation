/**
 * Ammo Explosion Resolution
 * Ammo explosions, heat-induced explosions and CASE protection levels.
 */

import type { IAmmoSlotState } from '@/types/gameplay/GameSessionInterfaces';

import type {
  CASEProtectionLevel,
  IAmmoExplosionResult,
  UnitCASEConfig,
} from './types';

// Constants
const HEAT_AUTO_EXPLOSION_THRESHOLD = 30;
const HEAT_EXPLOSION_TN8_THRESHOLD = 28;
const HEAT_EXPLOSION_TN6_THRESHOLD = 23;
const HEAT_EXPLOSION_TN4_THRESHOLD = 19;
const HEAT_EXPLOSION_TN_HIGH = 8;
const HEAT_EXPLOSION_TN_MEDIUM = 6;
const HEAT_EXPLOSION_TN_LOW = 4;

/**
 * Resolve an ammo bin explosion from a critical hit.
 * Damage = remainingRounds × damagePerRound, applied to IS at bin location.
 */
export function resolveAmmoExplosion(
  ammoState: Record<string, IAmmoSlotState>,
  binId: string,
  damagePerRound: number,
  caseProtection: CASEProtectionLevel,
): IAmmoExplosionResult | null {
  const bin = ammoState[binId];
  if (!bin) return null;

  if (bin.remainingRounds <= 0) {
    const updatedAmmoState: Record<string, IAmmoSlotState> = {
      ...ammoState,
      [binId]: { ...bin, remainingRounds: 0 },
    };
    return {
      totalDamage: 0,
      location: bin.location,
      caseProtection,
      binDestroyed: true,
      updatedAmmoState,
      binId,
      weaponType: bin.weaponType,
    };
  }

  const totalDamage = bin.remainingRounds * damagePerRound;

  const updatedAmmoState: Record<string, IAmmoSlotState> = {
    ...ammoState,
    [binId]: { ...bin, remainingRounds: 0 },
  };

  return {
    totalDamage,
    location: bin.location,
    caseProtection,
    binDestroyed: true,
    updatedAmmoState,
    binId,
    weaponType: bin.weaponType,
  };
}

/**
 * Determine CASE protection level for a location, considering
 * Clan OmniMech default CASE in side torsos.
 */
export function getCASEProtection(
  location: string,
  unitCASE: UnitCASEConfig = {},
  isClanOmnimech: boolean = false,
): CASEProtectionLevel {
  const explicitCASE = unitCASE[location];
  if (explicitCASE) return explicitCASE;

  if (isClanOmnimech) {
    if (location === 'left_torso' || location === 'right_torso') {
      return 'case';
    }
  }

  return 'none';
}

/**
 * Get the target number for heat-induced ammo explosion check.
 * Returns null if heat is below explosion threshold.
 *
 * Heat 19-22: TN 4 (roll >= 4 to avoid)
 * Heat 23-27: TN 6
 * Heat 28-29: TN 8
 * Heat 30+: Auto-explosion (TN = Infinity)
 */
export function getHeatAmmoExplosionTN(
  heatLevel: number,
  targetNumberModifier: number = 0,
): number | null {
  if (heatLevel >= HEAT_AUTO_EXPLOSION_THRESHOLD) return Infinity;
  if (heatLevel >= HEAT_EXPLOSION_TN8_THRESHOLD)
    return HEAT_EXPLOSION_TN_HIGH + targetNumberModifier;
  if (heatLevel >= HEAT_EXPLOSION_TN6_THRESHOLD)
    return HEAT_EXPLOSION_TN_MEDIUM + targetNumberModifier;
  if (heatLevel >= HEAT_EXPLOSION_TN4_THRESHOLD)
    return HEAT_EXPLOSION_TN_LOW + targetNumberModifier;
  return null;
}

/**
 * Check if a heat-induced ammo explosion occurs for a specific bin.
 */
export function checkHeatAmmoExplosion(
  heatLevel: number,
  diceRoller: () => number,
  targetNumberModifier: number = 0,
): boolean {
  const tn = getHeatAmmoExplosionTN(heatLevel, targetNumberModifier);
  if (tn === null) return false;
  if (tn === Infinity) return true;

  const d1 = diceRoller();
  const d2 = diceRoller();
  const total = d1 + d2;
  return total < tn;
}

/**
 * Ammo Explosion Resolution
 * The damage and bin state of one exploding ammo bin.
 */

import type { IAmmoSlotState } from '@/types/gameplay/GameSessionInterfaces';

import type { CASEProtectionLevel, IAmmoExplosionResult } from './types';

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

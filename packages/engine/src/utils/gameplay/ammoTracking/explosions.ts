/**
 * Ammo Explosion Resolution
 * The damage and bin state of one exploding ammo bin.
 */

import type { IAmmoSlotState } from '@/types/gameplay/GameSessionInterfaces';

import type { CASEProtectionLevel, IAmmoExplosionResult } from './types';

/**
 * The bin that heat sets off: the one whose single rack does the most damage,
 * and of equal racks the one with the most damage left (MegaMek 48fcb2f64
 * TWRulesHeat.java:110-150). The first bin wins a full tie.
 */
export function selectHeatExplosionBin(
  bins: readonly IAmmoSlotState[],
  damagePerRound: (bin: IAmmoSlotState) => number,
): IAmmoSlotState | undefined {
  let best: IAmmoSlotState | undefined;
  for (const bin of bins) {
    if (bin.remainingRounds <= 0 || !bin.isExplosive) continue;
    const lead = best ? damagePerRound(bin) - damagePerRound(best) : 1;
    if (
      !best ||
      lead > 0 ||
      (lead === 0 && bin.remainingRounds > best.remainingRounds)
    )
      best = bin;
  }
  return best;
}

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

import type { CombatLocationValues } from '@/types/gameplay';

import { STANDARD_STRUCTURE_TABLE } from './constants';

export interface IMechStructureOptions {
  /**
   * Include Tripod `'center_leg'` internal structure equal to the leg IS value
   * (MegaMek 48fcb2f64 `TripodMek.java:263-273`: `initializeInternal(leg, LOC_CENTER_LEG)`).
   */
  readonly isTripod?: boolean;
  /**
   * Clamp and round tonnage to the standard 20..100t 5-ton table brackets before
   * lookup (preserves runner hydration behavior for out-of-range tonnages).
   */
  readonly bracketToStandardTable?: boolean;
  /**
   * Populate `<side/center>_torso_rear` mirror keys alongside front torso keys
   * (used by `IUnitDamageState` via `createDamageState`).
   */
  readonly includeRearTorsoKeys?: boolean;
}

/**
 * Single owner for building BattleMech per-location internal structure maps
 * from tonnage across the compendium adapter, simulation runner hydration, and
 * damage-state constructors.
 */
export function buildMechStructureForTonnage(
  tonnage: number,
  options: IMechStructureOptions = {},
): Record<string, number> {
  const lookupTonnage = options.bracketToStandardTable
    ? Math.max(20, Math.min(100, Math.round(tonnage / 5) * 5))
    : tonnage;
  const entry =
    STANDARD_STRUCTURE_TABLE[lookupTonnage] ?? STANDARD_STRUCTURE_TABLE[50];

  return {
    head: entry.head,
    center_torso: entry.centerTorso,
    ...(options.includeRearTorsoKeys
      ? { center_torso_rear: entry.centerTorso }
      : {}),
    left_torso: entry.sideTorso,
    ...(options.includeRearTorsoKeys
      ? { left_torso_rear: entry.sideTorso }
      : {}),
    right_torso: entry.sideTorso,
    ...(options.includeRearTorsoKeys
      ? { right_torso_rear: entry.sideTorso }
      : {}),
    left_arm: entry.arm,
    right_arm: entry.arm,
    left_leg: entry.leg,
    right_leg: entry.leg,
    ...(options.isTripod ? { center_leg: entry.leg } : {}),
  };
}

/**
 * Typed overload helper returning `CombatLocationValues` with rear torso keys
 * included, for `IUnitDamageState` construction.
 */
export function buildCombatDamageStructureForTonnage(
  tonnage: number,
  options: Omit<IMechStructureOptions, 'includeRearTorsoKeys'> = {},
): CombatLocationValues {
  return buildMechStructureForTonnage(tonnage, {
    ...options,
    includeRearTorsoKeys: true,
  }) as CombatLocationValues;
}

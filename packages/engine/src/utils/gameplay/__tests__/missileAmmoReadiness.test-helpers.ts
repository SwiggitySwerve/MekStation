import type { IWeapon } from '@/simulation/ai/types';

// Projected nominal LRM data from the native catalog correction (#2408).
// This prerequisite verifies resource readiness, not cluster counts or catalog admission.
export function missile(rack = 16, capacity = -1): IWeapon {
  return {
    id: `source-unit-clan-lrm-${rack}-1`,
    name: rack <= 4 ? `LRM ${rack} (Clan)` : `LRM ${rack}`,
    damage: rack,
    heat: 0,
    minRange: 0,
    shortRange: 7,
    mediumRange: 14,
    longRange: 21,
    ammoPerTon: capacity,
    ammoWeaponType: rack <= 4 ? `clan-lrm-${rack}` : `lrm-${rack}`,
    destroyed: false,
  };
}

export const nativeRacks = [
  1, 2, 3, 4, 6, 7, 8, 9, 11, 12, 13, 14, 16, 17, 18, 19,
];

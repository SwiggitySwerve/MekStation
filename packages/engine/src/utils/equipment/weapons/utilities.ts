/**
 * Weapon Utility Functions
 *
 * Query functions for weapons. These are runtime helpers
 * (they call into `getEquipmentLoader()` for loaded weapon data) and
 * therefore must live under `src/utils/`, not `packages/engine/src/types/`. This file
 * was repatriated from `src/types/equipment/weapons/utilities.ts` —
 * the original location pulled a runtime import
 * (`@/services/equipment/EquipmentLoaderService`) into the type layer,
 * violating the rule that `packages/engine/src/types/` should not depend on runtime
 * services. Import these helpers from this runtime module directly.
 */
import { getEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import { type IWeapon } from '@/types/equipment/weapons/interfaces';

/**
 * All standard weapons combined (legacy export)
 * @deprecated Empty; runtime weapon data comes from EquipmentLoaderService
 */
export const ALL_STANDARD_WEAPONS: readonly IWeapon[] = [] as const;

/**
 * Get weapon by ID
 * Uses JSON-loaded data from EquipmentLoaderService
 */
export function getWeaponById(id: string): IWeapon | undefined {
  const loader = getEquipmentLoader();
  if (loader.getIsLoaded()) {
    return loader.getWeaponById(id) ?? undefined;
  }
  return undefined;
}

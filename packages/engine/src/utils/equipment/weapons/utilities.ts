/**
 * Weapon Utility Functions
 *
 * Query and filter functions for weapons. These are runtime helpers
 * (they call into `getEquipmentLoader()` for loaded weapon data) and
 * therefore must live under `src/utils/`, not `packages/engine/src/types/`. This file
 * was repatriated from `src/types/equipment/weapons/utilities.ts` —
 * the original location pulled a runtime import
 * (`@/services/equipment/EquipmentLoaderService`) into the type layer,
 * violating the rule that `packages/engine/src/types/` should not depend on runtime
 * services. Import these helpers from this runtime module directly.
 */
import type { TechBase } from '@/types/enums/TechBase';

import { getEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import {
  type IWeapon,
  WeaponCategory,
} from '@/types/equipment/weapons/interfaces';

/**
 * Get all standard weapons (excluding artillery and capital weapons)
 * Uses JSON-loaded data from EquipmentLoaderService
 */
function getAllStandardWeapons(): IWeapon[] {
  const loader = getEquipmentLoader();
  if (loader.getIsLoaded()) {
    return loader
      .getAllWeapons()
      .filter((w) => w.category !== WeaponCategory.ARTILLERY);
  }
  return [];
}

/**
 * All standard weapons combined (legacy export)
 * @deprecated Use getAllStandardWeapons() for runtime-loaded data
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

/**
 * Get weapons by category
 */
export function getWeaponsByCategory(category: WeaponCategory): IWeapon[] {
  return getAllStandardWeapons().filter((w) => w.category === category);
}

/**
 * Get weapons by tech base
 */
export function getWeaponsByTechBase(techBase: TechBase): IWeapon[] {
  return getAllStandardWeapons().filter((w) => w.techBase === techBase);
}

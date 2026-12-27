/**
 * Looks up a loaded weapon by id. A runtime service call, so it lives here and
 * not in `types/`.
 */
import { getEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import { type IWeapon } from '@/types/equipment/weapons/interfaces';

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

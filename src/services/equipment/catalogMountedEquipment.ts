import type { IEquipmentItem } from '@/types/equipment';

import { getEquipmentLookupService } from './EquipmentLookupService';
import { getEquipmentRegistry } from './EquipmentRegistry';

/**
 * The one catalog gate for an editor's mounted equipment (AGENTS.md invariant 1):
 * the status bar's weights and the vehicle crew both resolve mounts here.
 *
 * Ready means the equipment registry finished its full JSON catalog load. The
 * lookup's own `isInitialized()` is not this gate: it also turns true when the
 * JSON load fails and the lookup falls back to its built-in list.
 */
export function isMountedEquipmentCatalogReady(): boolean {
  return getEquipmentRegistry().isReady();
}

/**
 * A mount's catalog record, or undefined (unresolved) before the catalog is
 * ready. A React caller passes its rendered readiness
 * (`useEquipmentRegistry().isReady`, the same registry flag) so the result
 * follows the render.
 */
export function resolveCatalogMountedEquipment(
  equipmentId: string,
  isAmmo: boolean | undefined,
  catalogReady: boolean = isMountedEquipmentCatalogReady(),
): IEquipmentItem | undefined {
  return catalogReady
    ? getEquipmentLookupService().getMountedById(equipmentId, isAmmo === true)
    : undefined;
}

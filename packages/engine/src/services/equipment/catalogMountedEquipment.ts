import type { IEquipmentItem } from '@/types/equipment';

import { getEquipmentLookupService } from './EquipmentLookupService';
import { getEquipmentRegistry } from './EquipmentRegistry';

/**
 * The one catalog gate for an editor's mounted equipment (AGENTS.md invariant 1):
 * the status bar's weights, the turret figures and the vehicle crew all resolve
 * mounts here.
 *
 * Ready is the registry's own rule: the official equipment load finished with
 * no failed file. The lookup's hardcoded fallback list never counts.
 */
export function isMountedEquipmentCatalogReady(): boolean {
  return getEquipmentRegistry().isReady();
}

/**
 * A mount's catalog record (ammunition and launcher kept apart by `isAmmo`), or
 * undefined (unresolved) while the catalog is not ready. A React caller passes
 * its rendered readiness (`useEquipmentRegistry().isReady`) so the result follows
 * the render; the catalog check above still applies.
 */
export function resolveCatalogMountedEquipment(
  equipmentId: string,
  isAmmo: boolean | undefined,
  renderedReady = true,
): IEquipmentItem | undefined {
  return renderedReady && isMountedEquipmentCatalogReady()
    ? getEquipmentLookupService().getMountedById(equipmentId, isAmmo === true)
    : undefined;
}

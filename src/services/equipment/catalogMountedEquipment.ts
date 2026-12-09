import type { IEquipmentItem } from '@/types/equipment';

import { getEquipmentLookupService } from './EquipmentLookupService';
import { getEquipmentRegistry } from './EquipmentRegistry';

/**
 * The one catalog gate for an editor's mounted equipment (AGENTS.md invariant 1):
 * the status bar's weights, the turret figures and the vehicle crew all resolve
 * mounts here.
 *
 * Ready means the registry is ready AND the lookup reads the JSON catalog, that
 * is, the official equipment load finished with no failed file. Neither flag is
 * enough alone: the registry also reports ready after a failed load, and the
 * lookup also initialises on its hardcoded fallback list.
 */
export function isMountedEquipmentCatalogReady(): boolean {
  return (
    getEquipmentRegistry().isReady() &&
    getEquipmentLookupService().getDataSource() === 'json'
  );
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

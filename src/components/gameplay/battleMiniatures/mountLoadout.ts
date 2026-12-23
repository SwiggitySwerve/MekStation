/**
 * The mount list the board hands to the assembler. A saved unit and a
 * disclosed roster carry no weapon tonnage. The customizer has it from its
 * unit store, so the board reads it from the same catalog.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/tactical-map-interface/spec.md
 */
import { mapMechLocation } from '@/services/units/unitLoaderService/componentMappers';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { logger } from '@/utils/logger';

import type { IChassisHardpointTable } from '../miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { IBodyRequest } from './requests';

import { isKnownTonnage } from '../miniatureAssets/knownTonnage';

export function snapshotMounts(
  snapshot: NonNullable<IBodyRequest['custom']>,
): readonly IMiniatureMount[] {
  return snapshot.equipment.map((mount, index) => ({
    instanceId: String(index),
    equipmentId: mount.id,
    name: mount.name ?? mount.id,
    location: mapMechLocation(mount.location),
    slots: mount.slots,
    isRearMounted: mount.isRearMounted,
    ...(mount.isAmmo ? { category: EquipmentCategory.AMMUNITION } : {}),
  }));
}

/** Fills each unknown weight on a body with measured bores. Other bodies, and
 * a catalog that cannot load, keep the loadout as it is. */
export async function fillMountTonnage(
  table: IChassisHardpointTable,
  loadout: readonly IMiniatureMount[],
): Promise<readonly IMiniatureMount[]> {
  // A moved seat is chosen by the barrel measured before the move.
  if (!table.hardpoints.some((seat) => (seat.moved?.was ?? seat).barrelFit))
    return loadout;
  try {
    const { getEquipmentEntry } =
      await import('@/utils/construction/equipmentBVResolver');
    return loadout.map((mount) => {
      if (isKnownTonnage(mount.weight)) return mount;
      const weight = getEquipmentEntry(mount.equipmentId)?.weight;
      return isKnownTonnage(weight) ? { ...mount, weight } : mount;
    });
  } catch {
    logger.warn(
      'Battle miniature could not load weapon tonnage. Seating weapons without it.',
    );
    return loadout;
  }
}

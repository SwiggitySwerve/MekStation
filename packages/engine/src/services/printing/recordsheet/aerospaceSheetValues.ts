import type { IRecordSheetEquipment } from '@/types/printing';

import { weaponAttackValues } from '@/utils/construction/equipmentBV/weaponAttackValues';
import {
  getMountedBVLinkType,
  isArtemisCompatibleBVWeapon,
  linkArtemisBVWeapons,
} from '@/utils/construction/equipmentBV/weaponLinks';
import { getEquipmentEntry } from '@/utils/construction/equipmentBVResolver';

import type { ISimpleEquipmentInput } from './simpleEquipmentMapper';

/**
 * Adds the attack values an aircraft or Small Craft sheet prints for each
 * weapon at short, medium, long and extreme range (MegaMekLab 62bf19360382
 * StandardInventoryEntry.java:580-645). Artemis raises the first launcher in
 * its location that has none. Empty for a weapon without known values.
 */
export function withAttackValues(
  rows: readonly IRecordSheetEquipment[],
  equipment: readonly ISimpleEquipmentInput[] = [],
): IRecordSheetEquipment[] {
  const mounts = equipment.map((mount) => {
    const entry = getEquipmentEntry(mount.equipmentId ?? mount.id ?? '');
    return {
      id: entry?.id ?? '',
      location: mount.location,
      compatible: entry ? isArtemisCompatibleBVWeapon(entry.id) : false,
      link: entry && getMountedBVLinkType(entry.id),
      artemisType: undefined as 'iv' | 'v' | undefined,
    };
  });
  linkArtemisBVWeapons(
    mounts,
    mounts.flatMap(({ location, link }) =>
      link === 'iv' || link === 'v' ? [{ location, type: link }] : [],
    ),
  );
  return rows.map((row, index) => {
    const mount = mounts[index];
    if (!row.isWeapon || !mount) return { ...row, attackValues: [] };
    const values = weaponAttackValues(mount.id, 1, [mount.artemisType]);
    return {
      ...row,
      attackValues: (values ?? []).map((value) =>
        value > 0 ? String(Math.round(value)) : '-',
      ),
    };
  });
}

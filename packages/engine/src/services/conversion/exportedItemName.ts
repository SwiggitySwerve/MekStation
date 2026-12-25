/**
 * Names of mounted items in an exported MegaMek file.
 *
 * A mount from a loaded file has that file's name and keeps it. A mount added
 * in the editor has the display name of its catalog record, which is written as
 * MegaMek reads the item (`megaMekNames`). Only an exact catalog id counts as
 * added: a loaded fighter has the file's text as its id, and "SRM 4" in a Clan
 * file is the Clan launcher.
 */

import { currentEquipmentId } from '@/utils/construction/equipmentBV/sourceLookupAliases';
import {
  getAmmunitionEntry,
  getEquipmentEntry,
} from '@/utils/construction/equipmentBVResolver';
import {
  megaMekAmmunitionName,
  megaMekEquipmentName,
} from '@/utils/construction/megaMekNames';

// Ammunition first: a bin may share its id with a launcher, never its name,
// and the general lookup finds the bin too under the bin's retired id.
const KINDS = [
  { find: getAmmunitionEntry, nameOf: megaMekAmmunitionName },
  { find: getEquipmentEntry, nameOf: megaMekEquipmentName },
];

/** `equipmentId` may carry qualifiers after a colon, as in `ba-srm2:Shots1#`. */
export function exportedItemName(equipmentId: string, name: string): string {
  const id = currentEquipmentId(equipmentId.split(':')[0] ?? equipmentId);
  for (const { find, nameOf } of KINDS) {
    const record = find(id);
    const native =
      record?.id === id && record.name === name ? nameOf(id) : undefined;
    if (native) return native;
  }
  return name;
}

/** The unit with each added item under the name the file needs. */
export function withExportedItemNames<T extends object>(unit: T): T {
  if (!('equipment' in unit) || !Array.isArray(unit.equipment)) return unit;
  const mounts: readonly { equipmentId?: string; name?: string }[] =
    unit.equipment;
  return {
    ...unit,
    equipment: mounts.map((mount) =>
      mount.equipmentId && mount.name
        ? { ...mount, name: exportedItemName(mount.equipmentId, mount.name) }
        : mount,
    ),
  };
}

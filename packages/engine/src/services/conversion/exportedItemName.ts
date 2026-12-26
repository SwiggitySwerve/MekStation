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
import { WEAPON_CATALOG_FILES } from '@/utils/construction/equipmentBVCatalogData';
import {
  getAmmunitionEntry,
  getEquipmentEntry,
} from '@/utils/construction/equipmentBVResolver';
import { findInfantryWeapon } from '@/utils/construction/infantry/infantryWeaponResolver';
import {
  isUnknownToMegaMek,
  megaMekAmmunitionName,
  megaMekEquipmentName,
} from '@/utils/construction/megaMekNames';

// Ammunition first: a bin may share its id with a launcher, never its name,
// and the general lookup finds the bin too under the bin's retired id.
const KINDS = [
  { find: getAmmunitionEntry, nameOf: megaMekAmmunitionName },
  {
    // The lookup leaves out physical weapons, which have no fixed values.
    find: (id: string) => getEquipmentEntry(id) ?? weaponRecord(id),
    nameOf: megaMekEquipmentName,
  },
];

const weaponRecord = (id: string) =>
  WEAPON_CATALOG_FILES.flatMap((file) => file.items ?? []).find(
    (item) => item.id === id,
  );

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

/**
 * A platoon's weapon as MegaMek reads it. The editor's own labels are not all
 * infantry weapons there: "Flamer" is the 'Mech weapon and "Rifle" is nothing.
 */
export function exportedInfantryWeaponName(
  name: string,
  id: string | undefined,
): string {
  const catalogId = findInfantryWeapon({ id, name })?.editor?.catalogId;
  if (!catalogId || getEquipmentEntry(name)?.id === catalogId) return name;
  return (
    megaMekEquipmentName(catalogId) ??
    getEquipmentEntry(catalogId)?.name ??
    name
  );
}

/** The unit with each added item under the name the file needs. */
export function withExportedItemNames<T extends object>(unit: T): T {
  const mounts: unknown = (unit as { equipment?: unknown } | null)?.equipment;
  if (!Array.isArray(mounts)) return unit;
  return {
    ...unit,
    equipment: mounts.map((mount: { equipmentId?: string; name?: string }) =>
      mount.equipmentId && mount.name
        ? { ...mount, name: exportedItemName(mount.equipmentId, mount.name) }
        : mount,
    ),
  };
}

/** The names in the file that MegaMek finds no item for, each once. */
export function namesUnknownToMegaMek(unit: object): string[] {
  const mounts: unknown = (unit as { equipment?: unknown }).equipment;
  if (!Array.isArray(mounts)) return [];
  return [
    ...new Set(
      mounts.flatMap((mount: { equipmentId?: string; name?: string }) =>
        mount.equipmentId &&
        mount.name &&
        isUnknownToMegaMek(mount.equipmentId, mount.name)
          ? [mount.name]
          : [],
      ),
    ),
  ];
}

/** Marks MtfFile.java:952-1041 takes off the end of a slot before the lookup. */
const SLOT_MARKS =
  /(?:\s*\((?:R|T|FL|FR|RL|RR|SPLIT|OMNIPOD|ARMORED)\)|:SIZE:[\d.]+)*$/i;

interface IPlacedItem {
  readonly id: string;
  readonly location: string;
  readonly slots?: readonly number[];
}

/**
 * The text of one critical slot under MegaMek's name. The slot says only the
 * display name, so the unit's own items say which catalog record it is: first
 * one that sits in this slot, then any other.
 */
export function exportedSlotText(
  text: string,
  slot: { readonly location: string; readonly index: number },
  equipment: readonly IPlacedItem[],
): string {
  const here = (item: IPlacedItem) =>
    item.location === slot.location && !!item.slots?.includes(slot.index);
  const items = [
    ...equipment.filter(here),
    ...equipment.filter((item) => !here(item)),
  ];
  // A superheavy slot holds two bins as "first|second".
  return text
    .split('|')
    .map((part) => {
      const name = part.replace(SLOT_MARKS, '');
      const native = items
        .map((item) => exportedItemName(item.id, name))
        .find((found) => found !== name);
      return native ? native + part.slice(name.length) : part;
    })
    .join('|');
}

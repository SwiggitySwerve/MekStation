/**
 * The name MegaMek reads for a catalog item whose display name it reads as
 * nothing or as another item. The one owner for every file export, and for
 * reading such a name back.
 *
 * `megamek-names.json` holds only those items, by catalog id. Each name is one
 * that EquipmentType.get (EquipmentType.java:875-890 at 48fcb2f64) resolves to
 * the same item on Inner Sphere, Clan and mixed units, with or without the
 * "IS "/"Clan " prefix the file loaders try. "LRT 10" is not such a name: a
 * Clan unit reads it as the Clan launcher. An item that is absent is read
 * correctly under its display name, or MegaMek has no such item.
 * scripts/equipment-catalog/export-names.test.mjs holds all of this to what
 * MegaMek was seen to read.
 *
 * A bin can share its id with a launcher, so the two have separate tables.
 */

import NAMES from './megamek-names.json';

const equipment: Readonly<Record<string, string>> = NAMES.equipment;
const ammunition: Readonly<Record<string, string>> = NAMES.ammunition;

export const megaMekEquipmentName = (id: string): string | undefined =>
  equipment[id];
export const megaMekAmmunitionName = (id: string): string | undefined =>
  ammunition[id];

/**
 * Whether MegaMek has no item for this catalog record. `name` is the mount's:
 * an item from a loaded file has that file's name, which MegaMek may know.
 */
const unknown: Readonly<Record<string, string>> = NAMES.unknown;
export const isUnknownToMegaMek = (id: string, name: string): boolean =>
  unknown[id] === name;

/** The first catalog id listed for each name, as MegaMek matches it: without case. */
const idsByName = (names: Readonly<Record<string, string>>) => {
  const ids = new Map<string, string>();
  for (const [id, name] of Object.entries(names)) {
    const key = name.toLowerCase();
    if (!ids.has(key)) ids.set(key, id);
  }
  return ids;
};
const equipmentIds = idsByName(equipment);
const ammunitionIds = idsByName(ammunition);

export const equipmentIdOfMegaMekName = (name: string): string | undefined =>
  equipmentIds.get(name.trim().toLowerCase());
export const ammunitionIdOfMegaMekName = (name: string): string | undefined =>
  ammunitionIds.get(name.trim().toLowerCase());

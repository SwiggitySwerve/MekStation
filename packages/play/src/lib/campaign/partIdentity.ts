/**
 * The one name a campaign part goes by. Repair tickets carry a unit file's
 * critical-slot text (`ISERMediumLaser`), players type a name (`ER Medium
 * Laser`), and older saves hold salvage as `<enemy unit>::<slot text>`. Stock
 * is counted, reserved and spent under `partIdFor` of whichever name was
 * stored, so a saved ticket, order or lot never needs rewriting.
 */
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';

import { ratedActuatorName } from '@/lib/unit-cost/ratedActuator';
import {
  getEquipmentDependencyRevision,
  loadAmmunitionCatalog,
} from '@/utils/construction/equipmentBV/catalogLoader';
import { normalizeEquipmentId } from '@/utils/construction/equipmentBV/normalization';
import { currentEquipmentId } from '@/utils/construction/equipmentBV/sourceLookupAliases';

/** A repair's ammunition part: `ammo-<location>-<index>-<catalog ammo id>`. */
export const BIN_PART = /^ammo-[a-z-]+?-\d+-(.+)$/;

/**
 * The catalog ammunition a rounds part is for, a bin's own or one in stores.
 */
export function ammoIdOf(part: string): string | undefined {
  const held = BIN_PART.exec(partIdFor(part))?.[1];
  if (held === undefined) return undefined;
  // The second bin of a paired slot ends `-2` (UnitHydrationAmmo.ts).
  return loadAmmunitionCatalog().has(held) ? held : held.replace(/-2$/, '');
}

/**
 * Rounds in stores that no bin owns yet: a bin part of no location, slot 0. It
 * keeps them apart from a weapon of the same id (`mrm-20` is both).
 */
export const looseRoundsId = (ammoId: string): string =>
  `ammo-stores-0-${ammoId}`;

/** Mount markings on a slot text: how a part is fitted, not which part it is. */
const MOUNT_MARKINGS = /\s*\((?:omnipod|armored|r|t)\)/gi;

let cache = new Map<string, string>();
let cachedRevision = -1;

/**
 * The equipment catalog's id for a name it knows, otherwise the name in lower
 * case with dashes. Applying it to its own result returns the same id.
 */
export function partIdFor(name: string): string {
  const cached =
    cachedRevision === getEquipmentDependencyRevision()
      ? cache.get(name)
      : undefined;
  if (cached !== undefined) return cached;
  const bare = name.replace(/^.*::/, '').replace(MOUNT_MARKINGS, '').trim();
  const id =
    normalizeEquipmentId(bare)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .replace(BIN_PART, (part: string, ammo: string) =>
        part.replace(ammo, currentEquipmentId(ammo)),
      ) || 'part';
  // The first lookup loads the catalog, which moves the revision.
  const revision = getEquipmentDependencyRevision();
  if (revision !== cachedRevision) {
    cache = new Map();
    cachedRevision = revision;
  }
  cache.set(name, id);
  return id;
}

/**
 * The id a lot in stores, or an order for one, is counted under. An actuator
 * that records the weight of its unit counts as one of that weight.
 */
export const stockIdOf = ({
  partId,
  unitTonnage,
}: Pick<IPartsInventoryItem, 'partId' | 'unitTonnage'>): string => {
  const id = partIdFor(partId);
  return partIdFor(ratedActuatorName(id, unitTonnage) ?? id);
};

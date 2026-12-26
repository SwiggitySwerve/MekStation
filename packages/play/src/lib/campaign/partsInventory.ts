import type {
  IPartsInventory,
  IPartsInventoryItem,
} from '@/types/campaign/PartsInventory';
import type { IRepairPartRequirement } from '@/types/campaign/RepairTicket';

import { ratedActuator } from '@/lib/unit-cost/ratedActuator';
import { ratedEngine } from '@/lib/unit-cost/ratedEngine';
import { isArmorPoints } from '@/lib/unit-cost/spareSystem';

import { takeCompatibleAmmo } from './compatibleAmmunition';
import { ammoIdOf, looseRoundsId, partIdFor, stockIdOf } from './partIdentity';

/** An engine stored without a rating, by any of the names saves have used. */
const UNRATED_ENGINE = /(?:^|-)engine$/;

/**
 * The stock ids that fill a need for `partId`, the one to use first ahead: the
 * part itself and then, for a rated engine, the engines of unknown rating,
 * which fit any unit, or, for a bin's rounds, the stores' rounds of the same
 * ammunition. An actuator of known weight also takes one of unknown weight; a
 * ticket of an older save, which names no weight, takes any.
 */
function fittingIds(
  partId: string,
  stocked: Iterable<string>,
): readonly string[] {
  const ammo = ammoIdOf(partId);
  if (ammo !== undefined)
    return Array.from(new Set([partId, looseRoundsId(ammo)]));
  const actuator = ratedActuator(partId);
  if (actuator) return [partId, partIdFor(actuator.name)];
  if (partId.endsWith('-actuator'))
    return [
      partId,
      ...Array.from(stocked).filter(
        (id) => partIdFor(ratedActuator(id)?.name ?? '') === partId,
      ),
    ];
  if (!ratedEngine(partId)) return [partId];
  return [
    partId,
    ...Array.from(stocked).filter((id) => UNRATED_ENGINE.test(id)),
  ];
}

/** How many in `counts` could fill a need for `partId`. */
export function countFitting(
  counts: ReadonlyMap<string, number>,
  partId: string,
): number {
  return fittingIds(partId, counts.keys()).reduce(
    (sum, id) => sum + (counts.get(id) ?? 0),
    0,
  );
}

/**
 * Takes what fills `quantity` of `partId` out of `counts` and returns how many
 * are still short. With `compatibleAmmo` (the campaign option), ammunition the
 * bin's own stock does not cover comes from other stored ammunition that fits;
 * with `'same'` (a refit, `refitStores.ts`) only the same kind from any bin.
 * This is the one place that decides what stores can fill a need.
 */
export function takeFromCounts(
  counts: Map<string, number>,
  partId: string,
  quantity: number,
  compatibleAmmo: boolean | 'same' = false,
): number {
  let short = quantity;
  for (const id of fittingIds(partId, counts.keys())) {
    const taken = Math.min(short, counts.get(id) ?? 0);
    if (taken <= 0) continue;
    counts.set(id, (counts.get(id) ?? 0) - taken);
    short -= taken;
  }
  return compatibleAmmo
    ? takeCompatibleAmmo(counts, partId, short, compatibleAmmo !== 'same')
    : short;
}

/**
 * How many of each need `counts` cannot fill, in the order given; what fills
 * them is taken out. Every need gets its own stock before any need takes
 * compatible ammunition. `spares` of a need is the part of its quantity held as
 * a stock level, which only the exact part fills.
 */
export function coverNeeds(
  counts: Map<string, number>,
  needs: readonly {
    readonly partId: string;
    readonly quantity: number;
    readonly spares?: number;
  }[],
  compatibleAmmo = false,
): readonly number[] {
  const spares = needs.map((need) => (compatibleAmmo ? (need.spares ?? 0) : 0));
  const short = needs.map(
    (need, index) => need.quantity - (spares[index] ?? 0),
  );
  const order = exactNeedsFirst(
    needs.map((need, index) => ({ partId: need.partId, index })),
  );
  for (const { partId, index } of order)
    short[index] = takeFromCounts(counts, partId, short[index] ?? 0);
  if (!compatibleAmmo) return short;
  for (const { partId, index } of order)
    short[index] = takeCompatibleAmmo(counts, partId, short[index] ?? 0);
  for (const { partId, index } of order)
    short[index] =
      (short[index] ?? 0) + takeFromCounts(counts, partId, spares[index] ?? 0);
  return short;
}

/**
 * Needs in the order stock is promised to them: exact parts before rated
 * engines and actuators, so one of unknown rating goes to a need that names
 * none.
 */
export function exactNeedsFirst<T extends { readonly partId: string }>(
  needs: readonly T[],
): readonly T[] {
  const rated = ({ partId }: T) =>
    Number((ratedEngine(partId) ?? ratedActuator(partId)) !== undefined);
  return needs.toSorted((a, b) => rated(a) - rated(b));
}

export function addInventoryItem(
  inventory: IPartsInventory | undefined,
  item: IPartsInventoryItem,
): IPartsInventory {
  if (item.quantity <= 0) {
    return inventory ?? [];
  }
  const current = inventory ?? [];
  const existingIndex = current.findIndex(
    (entry) => entry.inventoryId === item.inventoryId,
  );
  const existing = current[existingIndex];
  if (!existing) {
    return [...current, item];
  }

  const next = [...current];
  next[existingIndex] = {
    ...existing,
    quantity: Math.max(existing.quantity, item.quantity),
  };
  return next.filter((entry) => entry.quantity > 0);
}

/**
 * Takes the whole spare that does this job alone, if stores hold one, or armor
 * points of the unit's own kind, if they hold enough. Asked
 * before `takeFromCounts`, so a part of no recorded kind stays for a unit whose
 * own kind is not in stores.
 */
export function takeSpare(
  counts: Map<string, number>,
  { spare, matched, quantity }: IRepairPartRequirement,
): boolean {
  if (spare === undefined || matched || quantity <= 0) return false;
  const held = counts.get(spare) ?? 0;
  const used = isArmorPoints(spare) ? quantity : 1;
  if (held < used) return false;
  counts.set(spare, held - used);
  return true;
}

export function hasRequiredParts(
  inventory: IPartsInventory | undefined,
  requirements: readonly IRepairPartRequirement[],
  compatibleAmmo = false,
): boolean {
  return stockCovers(countParts(inventory), requirements, compatibleAmmo);
}

/** `hasRequiredParts` over stock counted once (`countParts`) for many repairs. */
export function stockCovers(
  stock: ReadonlyMap<string, number>,
  requirements: readonly IRepairPartRequirement[],
  compatibleAmmo: boolean,
): boolean {
  const counts = new Map(stock);
  return requirements.every(
    (requirement) =>
      requirement.matched ||
      takeSpare(counts, requirement) ||
      takeFromCounts(
        counts,
        partIdFor(requirement.partId),
        requirement.quantity,
        compatibleAmmo,
      ) === 0,
  );
}

/**
 * Stores less what the requirements take. Rounds that a conversion leaves over
 * are added back under the bin they were loaded for.
 */
export function consumeRequiredParts(
  inventory: IPartsInventory | undefined,
  requirements: readonly IRepairPartRequirement[],
  compatibleAmmo: boolean | 'same' = false,
): IPartsInventory {
  let next: IPartsInventory = [...(inventory ?? [])];
  for (const requirement of requirements) {
    if (requirement.matched || requirement.quantity <= 0) continue;
    const before = countParts(next);
    const after = new Map(before);
    const partId = partIdFor(requirement.partId);
    if (!takeSpare(after, requirement))
      takeFromCounts(after, partId, requirement.quantity, compatibleAmmo);
    for (const [id, count] of Array.from(after)) {
      const change = count - (before.get(id) ?? 0);
      if (change < 0) next = consumePart(next, id, -change);
      else if (change > 0) next = returnRounds(next, id, change);
    }
  }
  return next;
}

/** Adds converted rounds to the part's first lot, or to a new lot. */
function returnRounds(
  inventory: IPartsInventory,
  partId: string,
  quantity: number,
): IPartsInventory {
  const index = inventory.findIndex((lot) => partIdFor(lot.partId) === partId);
  const lot = inventory[index];
  if (lot)
    return inventory.with(index, {
      ...lot,
      quantity: lot.quantity + quantity,
    });
  // Only a conversion returns rounds, and it took them from another lot.
  return [
    ...inventory,
    {
      inventoryId: `converted-ammo-${partId}`,
      partId,
      partName: `Ammo Rounds (${partId.replace(/^ammo-/, '')})`,
      quantity,
      source: 'manual',
      acquiredAt: new Date(0).toISOString(),
    },
  ];
}

/** Stock on hand by `stockIdOf`. */
export function countParts(
  inventory: IPartsInventory | undefined,
): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const item of inventory ?? []) {
    const partId = stockIdOf(item);
    counts.set(partId, (counts.get(partId) ?? 0) + item.quantity);
  }
  return counts;
}

function consumePart(
  inventory: readonly IPartsInventoryItem[],
  partId: string,
  quantity: number,
): IPartsInventory {
  let remaining = quantity;
  const next: IPartsInventoryItem[] = [];
  for (const item of inventory) {
    if (stockIdOf(item) !== partId || remaining <= 0) {
      next.push(item);
      continue;
    }
    const consumed = Math.min(item.quantity, remaining);
    remaining -= consumed;
    const quantityLeft = item.quantity - consumed;
    if (quantityLeft > 0) {
      next.push({ ...item, quantity: quantityLeft });
    }
  }
  return next;
}

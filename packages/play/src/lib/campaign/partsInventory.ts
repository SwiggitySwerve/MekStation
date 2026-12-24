import type {
  IPartsInventory,
  IPartsInventoryItem,
} from '@/types/campaign/PartsInventory';
import type { IRepairPartRequirement } from '@/types/campaign/RepairTicket';

import { ratedEngine } from '@/lib/unit-cost/ratedEngine';

import { partIdFor } from './partIdentity';

/** An engine stored without a rating, by any of the names saves have used. */
const UNRATED_ENGINE = /(?:^|-)engine$/;

/**
 * The stock ids that fill a need for `partId`, the one to use first ahead: the
 * part itself and, for a rated engine, then the engines of unknown rating,
 * which fit any unit.
 */
function fittingIds(
  partId: string,
  stocked: Iterable<string>,
): readonly string[] {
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
 * are still short.
 */
export function takeFromCounts(
  counts: Map<string, number>,
  partId: string,
  quantity: number,
): number {
  let short = quantity;
  for (const id of fittingIds(partId, counts.keys())) {
    const taken = Math.min(short, counts.get(id) ?? 0);
    if (taken <= 0) continue;
    counts.set(id, (counts.get(id) ?? 0) - taken);
    short -= taken;
  }
  return short;
}

/**
 * Needs in the order stock is promised to them: exact parts before rated
 * engines, so an engine of unknown rating goes to a need that names no rating.
 */
export function exactNeedsFirst<T extends { readonly partId: string }>(
  needs: readonly T[],
): readonly T[] {
  const rated = (need: T) => Number(ratedEngine(need.partId) !== undefined);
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

export function hasRequiredParts(
  inventory: IPartsInventory | undefined,
  requirements: readonly IRepairPartRequirement[],
): boolean {
  const counts = new Map(countParts(inventory));
  return requirements.every(
    (requirement) =>
      requirement.matched ||
      takeFromCounts(
        counts,
        partIdFor(requirement.partId),
        requirement.quantity,
      ) === 0,
  );
}

export function consumeRequiredParts(
  inventory: IPartsInventory | undefined,
  requirements: readonly IRepairPartRequirement[],
): IPartsInventory {
  let next: IPartsInventory = [...(inventory ?? [])];
  for (const requirement of requirements) {
    if (requirement.matched || requirement.quantity <= 0) continue;
    const counts = countParts(next);
    let remaining = requirement.quantity;
    for (const id of fittingIds(partIdFor(requirement.partId), counts.keys())) {
      next = consumePart(next, id, remaining);
      remaining -= Math.min(remaining, counts.get(id) ?? 0);
    }
  }
  return next;
}

/** Stock on hand by `partIdFor` name. */
export function countParts(
  inventory: IPartsInventory | undefined,
): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const item of inventory ?? []) {
    const partId = partIdFor(item.partId);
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
    if (partIdFor(item.partId) !== partId || remaining <= 0) {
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

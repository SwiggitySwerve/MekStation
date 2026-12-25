/**
 * Parts a refit takes from the campaign's stores before it buys any, as MekHQ
 * does (e7adc2c6f Refit.java:1373-1405, `isFoundInTheWarehouse`, and 1215-1236
 * for ammunition). A stored part counts only when what is recorded of it says it
 * fits (`IRefitPart.stock`): an actuator needs the weight of the unit it came
 * off (MekActuator.java:130-133), ammunition is the same kind from any bin
 * (AmmoStorage.java:201-204). An engine, gyro, cockpit or frame says it in its
 * name (`ratedEngine.ts`, `spareSystem.ts`).
 */
import type {
  IPartsInventory,
  IPartsInventoryItem,
} from '@/types/campaign/PartsInventory';
import type { IRefitSpare } from '@/types/campaign/Refit';

import type { IRefitPart } from './refitParts';

import { BIN_PART, partIdFor } from '../partIdentity';
import {
  consumeRequiredParts,
  countParts,
  takeFromCounts,
} from '../partsInventory';

export interface IRefitSupply {
  /** What is left to buy; a part that stores hold in full is not in it. */
  readonly toBuy: readonly IRefitPart[];
  /** What stores supply, each part once. */
  readonly fromStores: readonly {
    readonly partId: string;
    readonly name: string;
    readonly quantity: number;
    readonly unitTonnage?: number;
  }[];
  /** What orders on their way to stores supply, each part once. */
  readonly onTheWay: IRefitSupply['fromStores'];
  /** Rounds of the bought tons that no bin of the design holds. */
  readonly leftOver: readonly IRefitSpare[];
}

/** The lots that fit a unit of this weight; all lots when none is asked for. */
const fitting = (
  inventory: IPartsInventory | undefined,
  unitTonnage: number | undefined,
): IPartsInventory =>
  (inventory ?? []).filter(
    (lot) => unitTonnage === undefined || lot.unitTonnage === unitTonnage,
  );

/**
 * Split a refit's new parts into those in stores, those on their way there
 * (`incoming`, `sparesOnTheWay`) and those to buy (Refit.java:1373-1405).
 */
export function refitSupply(
  parts: readonly IRefitPart[],
  inventory: IPartsInventory | undefined,
  incoming: IPartsInventory = [],
): IRefitSupply {
  const stored = supplyFrom(parts, inventory);
  const underway = supplyFrom(stored.rest, incoming);
  return {
    ...inWholeTons(underway.rest),
    fromStores: stored.taken,
    onTheWay: underway.taken,
  };
}

/**
 * Missing rounds of one kind are bought together, in whole tons
 * (Refit.java:1229-1237); what the bins do not hold goes into stores with the
 * finished refit (java:2358-2363).
 */
function inWholeTons(
  parts: readonly IRefitPart[],
): Pick<IRefitSupply, 'toBuy' | 'leftOver'> {
  const toBuy = new Map<string | IRefitPart, IRefitPart>();
  for (const part of parts) {
    const { stock, value } = part;
    const key = stock?.soldBy ? partIdFor(stock.partId) : part;
    const same = toBuy.get(key);
    toBuy.set(
      key,
      stock && same?.stock
        ? {
            ...same,
            value: same.value + value,
            stock: {
              ...stock,
              quantity: same.stock.quantity + stock.quantity,
            },
          }
        : part,
    );
  }
  const leftOver: IRefitSpare[] = [];
  return {
    toBuy: Array.from(toBuy.values(), (part) => {
      const { stock, value } = part;
      if (!stock?.soldBy) return part;
      const quantity = Math.ceil(stock.quantity / stock.soldBy) * stock.soldBy;
      if (quantity > stock.quantity)
        leftOver.push({
          partId: partIdFor(stock.partId),
          partName: stock.name,
          quantity: quantity - stock.quantity,
        });
      return {
        ...part,
        value: (value * quantity) / stock.quantity,
        stock: { ...stock, quantity },
      };
    }),
    leftOver,
  };
}

/** What these lots supply, and what they do not. */
function supplyFrom(
  parts: readonly IRefitPart[],
  inventory: IPartsInventory | undefined,
): {
  readonly rest: readonly IRefitPart[];
  readonly taken: IRefitSupply['fromStores'];
} {
  const pools = new Map<number | undefined, Map<string, number>>();
  const taken = new Map<string, IRefitSupply['fromStores'][number]>();
  const rest = parts.flatMap((part) => {
    const { stock, value } = part;
    if (!stock) return [part];
    const { name, unitTonnage } = stock;
    const id = partIdFor(stock.partId);
    const left =
      pools.get(unitTonnage) ??
      new Map(countParts(fitting(inventory, unitTonnage)));
    pools.set(unitTonnage, left);
    // Only ammunition has another name that fills it: the bin that held it.
    // `takeFromCounts` would also give an engine of no recorded rating.
    let used = 0;
    if (BIN_PART.test(id))
      used = stock.quantity - takeFromCounts(left, id, stock.quantity, 'same');
    else {
      const held = left.get(id) ?? 0;
      used = Math.min(held, stock.quantity);
      left.set(id, held - used);
    }
    if (used === 0) return [part];
    taken.set(id, {
      partId: id,
      name,
      quantity: (taken.get(id)?.quantity ?? 0) + used,
      ...(unitTonnage !== undefined && { unitTonnage }),
    });
    const quantity = stock.quantity - used;
    return quantity > 0
      ? [
          {
            ...part,
            value: (value * quantity) / stock.quantity,
            stock: { ...stock, quantity },
          },
        ]
      : [];
  });
  return { rest, taken: Array.from(taken.values()) };
}

/** Take the parts out of stores. `lots` is what a cancelled order puts back. */
export function takeFromStores(
  inventory: IPartsInventory | undefined,
  fromStores: IRefitSupply['fromStores'],
): {
  readonly inventory: IPartsInventory;
  readonly lots: readonly IPartsInventoryItem[];
} {
  let next: IPartsInventory = inventory ?? [];
  for (const { partId, quantity, unitTonnage } of fromStores) {
    const fits = fitting(next, unitTonnage);
    const kept = new Map(
      consumeRequiredParts(
        fits,
        [{ partId, quantity, matched: false }],
        'same',
      ).map((lot) => [lot.inventoryId, lot.quantity]),
    );
    const eligible = new Set(fits.map((lot) => lot.inventoryId));
    next = next.flatMap((lot) => {
      if (!eligible.has(lot.inventoryId)) return [lot];
      const left = kept.get(lot.inventoryId) ?? 0;
      return left > 0 ? [{ ...lot, quantity: left }] : [];
    });
  }
  const after = new Map(next.map((lot) => [lot.inventoryId, lot.quantity]));
  return {
    inventory: next,
    lots: (inventory ?? []).flatMap((lot) => {
      const quantity = lot.quantity - (after.get(lot.inventoryId) ?? 0);
      return quantity > 0 ? [{ ...lot, quantity }] : [];
    }),
  };
}

/** Put lots back; one that was split joins what is left of it. */
export function returnToStores(
  inventory: IPartsInventory | undefined,
  lots: readonly IPartsInventoryItem[],
): IPartsInventory {
  const back = new Map(lots.map((lot) => [lot.inventoryId, lot]));
  const joined = (inventory ?? []).map((lot) => {
    const returned = back.get(lot.inventoryId);
    back.delete(lot.inventoryId);
    return returned
      ? { ...lot, quantity: lot.quantity + returned.quantity }
      : lot;
  });
  return [...joined, ...Array.from(back.values())];
}

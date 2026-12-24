/**
 * Parts a refit takes from the campaign's stores before it buys any, as MekHQ
 * does (e7adc2c6f Refit.java:1373-1405, `isFoundInTheWarehouse`). A stored part
 * counts only when its name says it fits (`IRefitPart.stock`), so a gyro or an
 * actuator of an unknown unit is not used.
 */
import type {
  IPartsInventory,
  IPartsInventoryItem,
} from '@/types/campaign/PartsInventory';

import type { IRefitPart } from './refitParts';

import { partIdFor } from '../partIdentity';
import { consumeRequiredParts, countParts } from '../partsInventory';

export interface IRefitSupply {
  /** What is left to buy; a part that stores hold in full is not in it. */
  readonly toBuy: readonly IRefitPart[];
  /** What stores supply, each part once. */
  readonly fromStores: readonly {
    readonly partId: string;
    readonly name: string;
    readonly quantity: number;
  }[];
}

/** Split a refit's new parts into those in stores and those to buy. */
export function refitSupply(
  parts: readonly IRefitPart[],
  inventory: IPartsInventory | undefined,
): IRefitSupply {
  const left = new Map(countParts(inventory));
  const taken = new Map<string, { name: string; quantity: number }>();
  const toBuy = parts.flatMap((part) => {
    const { stock, value } = part;
    if (!stock) return [part];
    const id = partIdFor(stock.partId);
    const held = left.get(id) ?? 0;
    const used = Math.min(held, stock.quantity);
    if (used === 0) return [part];
    left.set(id, held - used);
    taken.set(id, {
      name: stock.name,
      quantity: (taken.get(id)?.quantity ?? 0) + used,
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
  return {
    toBuy,
    fromStores: Array.from(taken, ([partId, part]) => ({ partId, ...part })),
  };
}

/** Take the parts out of stores. `lots` is what a cancelled order puts back. */
export function takeFromStores(
  inventory: IPartsInventory | undefined,
  fromStores: IRefitSupply['fromStores'],
): {
  readonly inventory: IPartsInventory;
  readonly lots: readonly IPartsInventoryItem[];
} {
  const next = consumeRequiredParts(
    inventory,
    fromStores.map(({ partId, quantity }) => ({
      partId,
      quantity,
      matched: false,
    })),
  );
  const kept = new Map(next.map((lot) => [lot.inventoryId, lot.quantity]));
  return {
    inventory: next,
    lots: (inventory ?? []).flatMap((lot) => {
      const quantity = lot.quantity - (kept.get(lot.inventoryId) ?? 0);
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

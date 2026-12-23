/** The price fields of one equipment catalog item. */
export interface IPricedEquipment {
  readonly id: string;
  /** Weapons, electronics and other equipment. */
  readonly costCBills?: number;
  /** Ammunition: the price of one bin. */
  readonly costPerTon?: number;
}

export type EquipmentPriceKind = 'equipment' | 'ammunition';

/** The catalog price of one item, or undefined when the catalog has none. */
export type EquipmentPriceLookup = (
  equipmentId: string,
  kind: EquipmentPriceKind,
) => number | undefined;

/**
 * Index catalog items by id. Ammunition and equipment are separate because the
 * catalog gives some bins the id of their launcher (`ams`, `clan-lb-2-x-ac`).
 * A later item with the same id and kind replaces an earlier one.
 */
export function createEquipmentPriceLookup(
  items: Iterable<IPricedEquipment>,
): EquipmentPriceLookup {
  const prices = {
    equipment: new Map<string, number>(),
    ammunition: new Map<string, number>(),
  };
  for (const item of Array.from(items)) {
    if (item.costPerTon !== undefined)
      prices.ammunition.set(item.id, item.costPerTon);
    if (item.costCBills !== undefined)
      prices.equipment.set(item.id, item.costCBills);
  }
  return (equipmentId, kind) => prices[kind].get(equipmentId);
}

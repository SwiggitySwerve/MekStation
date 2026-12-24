/**
 * The C-bill price of a DropShip, after MegaMek 48fcb2f64
 * common/cost/DropShipCostCalculator.java.
 */
import type { IUnitCost } from './mechCost';
import type { EquipmentPriceLookup } from './priceLookup';

import { bayCost } from './largeCraftBays';
import { fact, type ILargeCraftUnit } from './largeCraftUnit';
import { wholeCents } from './mounts';
import { smallCraftSystemCost } from './smallCraftCost';

/** Standard, prototype and no collar (common/units/Dropship.java COLLAR_*). */
const COLLARS: readonly number[] = [10_000, 1_010_000, 0];

export function calculateDropShipCost(
  unit: ILargeCraftUnit,
  priceOf: EquipmentPriceLookup,
): IUnitCost {
  const unpriced = new Set<string>();
  const parts =
    smallCraftSystemCost(unit, true, priceOf, unpriced) +
    (COLLARS[fact(unit, 'collarType', unpriced)] ?? 0) +
    bayCost(unit, unpriced) +
    5_000 *
      (fact(unit, 'lifeBoats', unpriced) + fact(unit, 'escapePods', unpriced));
  // Dropship.java:456.
  const multiplier = /spheroid/i.test(unit.motionType ?? '') ? 28 : 36;
  return {
    total: wholeCents(parts * multiplier),
    unpriced: Array.from(unpriced),
  };
}

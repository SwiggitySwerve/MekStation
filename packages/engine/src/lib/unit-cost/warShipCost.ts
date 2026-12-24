import type { ILargeCraftUnit } from './largeCraftUnit';
/**
 * The C-bill price of a WarShip, after MegaMek 48fcb2f64
 * common/cost/WarShipCostCalculator.java.
 */
import type { IUnitCost } from './mechCost';
import type { EquipmentPriceLookup } from './priceLookup';

import {
  capitalCommonCost,
  driveCoreTons,
  jumpDriveCost,
} from './largeCraftCapital';
import { wholeCents } from './mounts';

export function calculateWarShipCost(
  unit: ILargeCraftUnit,
  priceOf: EquipmentPriceLookup,
): IUnitCost {
  const unpriced = new Set<string>();
  const thrust = unit.movement?.safeThrust;
  if (thrust === undefined) unpriced.add('thrust');
  // common/units/Warship.java:127-133.
  const integrity = Math.ceil(2 + driveCoreTons(unit, unpriced) / 25_000);
  const parts =
    capitalCommonCost(unit, priceOf, unpriced) +
    // Maneuvering drive and engine.
    500 * (thrust ?? 0) * (unit.tonnage / 100) +
    1_000 * (thrust ?? 0) * unit.tonnage * 0.06 +
    jumpDriveCost(unit, 20_000, integrity, unpriced) * 5 +
    20_000_000 * (50 + unit.tonnage / 10_000);
  return { total: wholeCents(parts * 2), unpriced: Array.from(unpriced) };
}

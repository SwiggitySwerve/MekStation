import type { ILargeCraftUnit } from './largeCraftUnit';
/**
 * The C-bill price of a JumpShip, after MegaMek 48fcb2f64
 * common/cost/JumpShipCostCalculator.java.
 */
import type { IUnitCost } from './mechCost';
import type { EquipmentPriceLookup } from './priceLookup';

import {
  capitalCommonCost,
  driveCoreTons,
  jumpDriveCost,
} from './largeCraftCapital';
import { wholeCents } from './mounts';

export function calculateJumpShipCost(
  unit: ILargeCraftUnit,
  priceOf: EquipmentPriceLookup,
): IUnitCost {
  const unpriced = new Set<string>();
  // Jumpship.java:812-818.
  const integrity = Math.ceil(1.2 + driveCoreTons(unit, unpriced) / 60_000);
  const parts =
    capitalCommonCost(unit, priceOf, unpriced) +
    // The station-keeping engine.
    1_000 * unit.tonnage * 0.012 +
    jumpDriveCost(unit, 7_500, integrity, unpriced) +
    10_000_000 * (unit.tonnage / 10_000);
  return {
    total: wholeCents(parts * 1.25),
    unpriced: Array.from(unpriced),
  };
}

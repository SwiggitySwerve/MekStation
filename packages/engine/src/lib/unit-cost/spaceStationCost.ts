import type { ILargeCraftUnit } from './largeCraftUnit';
/**
 * The C-bill price of a space station, after MegaMek 48fcb2f64
 * common/cost/SpaceStationCostCalculator.java.
 */
import type { IUnitCost } from './mechCost';
import type { EquipmentPriceLookup } from './priceLookup';

import { capitalCommonCost } from './largeCraftCapital';
import { wholeCents } from './mounts';

export function calculateSpaceStationCost(
  unit: ILargeCraftUnit,
  priceOf: EquipmentPriceLookup,
): IUnitCost {
  const unpriced = new Set<string>();
  const parts =
    capitalCommonCost(unit, priceOf, unpriced) +
    // The station-keeping engine.
    1_000 * unit.tonnage * 0.012;
  if (unit.isModular === undefined) unpriced.add('isModular');
  // SpaceStation.java:143-151. A file's modular mark means a K-F adapter at
  // 100000 tons or less.
  const multiplier = !unit.isModular ? 5 : unit.tonnage > 100_000 ? 50 : 20;
  return {
    total: wholeCents(parts * multiplier),
    unpriced: Array.from(unpriced),
  };
}

/** Small craft, DropShips, JumpShips, WarShips and space stations. */
import { unitPriceGroup } from '@/types/campaign/options/priceGroups';

import type { ILargeCraftUnit } from './largeCraftUnit';
import type { IUnitCost } from './mechCost';
import type { EquipmentPriceLookup } from './priceLookup';

import { calculateDropShipCost } from './dropShipCost';
import { calculateJumpShipCost } from './jumpShipCost';
import { calculateSmallCraftCost } from './smallCraftCost';
import { calculateSpaceStationCost } from './spaceStationCost';
import { calculateWarShipCost } from './warShipCost';

const CALCULATORS: Readonly<Record<string, typeof calculateDropShipCost>> = {
  smallCraft: calculateSmallCraftCost,
  dropShip: calculateDropShipCost,
  jumpShip: calculateJumpShipCost,
  warShip: calculateWarShipCost,
  spaceStation: calculateSpaceStationCost,
};

/** Undefined for any other kind of unit. */
export function calculateLargeCraftCost(
  design: object,
  priceOf: EquipmentPriceLookup,
): IUnitCost | undefined {
  const kind = unitPriceGroup(design).split('/')[0] ?? '';
  return CALCULATORS[kind]?.(design as ILargeCraftUnit, priceOf);
}

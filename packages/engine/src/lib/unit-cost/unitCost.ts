/** The price of any design the game can price, by what kind of unit it is. */
import type { EquipmentPriceLookup } from './priceLookup';

import {
  calculateMechCost,
  type IMechCostUnit,
  type IUnitCost,
} from './mechCost';
import { calculateVehicleCost, type IVehicleCostUnit } from './vehicleCost';

/** Undefined for aircraft, infantry, support vehicles and what is no design. */
export function calculateUnitCost(
  design: unknown,
  priceOf: EquipmentPriceLookup,
): IUnitCost | undefined {
  if (!design || typeof design !== 'object') return undefined;
  if ('gyro' in design)
    return calculateMechCost(design as unknown as IMechCostUnit, priceOf);
  const { unitType, motionType } = design as Partial<IVehicleCostUnit>;
  return (unitType === 'Vehicle' || unitType === 'VTOL') && motionType
    ? calculateVehicleCost(design as unknown as IVehicleCostUnit, priceOf)
    : undefined;
}

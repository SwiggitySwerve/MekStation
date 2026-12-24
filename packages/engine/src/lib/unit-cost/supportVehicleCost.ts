/** Ground and VTOL support vehicles. */
import type { IUnitCost } from './mechCost';
import type { EquipmentPriceLookup } from './priceLookup';

export function calculateSupportVehicleCost(
  _design: object,
  _priceOf: EquipmentPriceLookup,
): IUnitCost | undefined {
  return undefined;
}

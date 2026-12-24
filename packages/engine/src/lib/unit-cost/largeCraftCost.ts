/** Small craft, DropShips, JumpShips, WarShips and space stations. */
import type { IUnitCost } from './mechCost';
import type { EquipmentPriceLookup } from './priceLookup';

export function calculateLargeCraftCost(
  _design: object,
  _priceOf: EquipmentPriceLookup,
): IUnitCost | undefined {
  return undefined;
}

/** Conventional infantry. */
import type { IUnitCost } from './mechCost';
import type { EquipmentPriceLookup } from './priceLookup';

export function calculateInfantryCost(
  _design: object,
  _priceOf: EquipmentPriceLookup,
): IUnitCost | undefined {
  return undefined;
}

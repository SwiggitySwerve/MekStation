/** Aerospace, conventional and fixed-wing support fighters. */
import type { IUnitCost } from './mechCost';
import type { EquipmentPriceLookup } from './priceLookup';

export function calculateAeroCost(
  _design: object,
  _priceOf: EquipmentPriceLookup,
): IUnitCost | undefined {
  return undefined;
}

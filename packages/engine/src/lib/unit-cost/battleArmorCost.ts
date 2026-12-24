/** Battle armor. */
import type { IUnitCost } from './mechCost';
import type { EquipmentPriceLookup } from './priceLookup';

export function calculateBattleArmorCost(
  _design: object,
  _priceOf: EquipmentPriceLookup,
): IUnitCost | undefined {
  return undefined;
}

/** The price of any design, by what kind of unit it is. */
import { unitPriceGroup } from '@/types/campaign/options/priceGroups';

import type { EquipmentPriceLookup } from './priceLookup';

import { calculateAeroCost } from './aeroCost';
import { calculateBattleArmorCost } from './battleArmorCost';
import { calculateInfantryCost } from './infantryCost';
import { calculateLargeCraftCost } from './largeCraftCost';
import {
  calculateMechCost,
  type IMechCostUnit,
  type IUnitCost,
} from './mechCost';
import { calculateProtoMechCost } from './protoMechCost';
import { calculateSupportVehicleCost } from './supportVehicleCost';
import { calculateVehicleCost, type IVehicleCostUnit } from './vehicleCost';

/** Undefined for what is no design, and for a kind nobody sells. */
export function calculateUnitCost(
  design: unknown,
  priceOf: EquipmentPriceLookup,
): IUnitCost | undefined {
  if (!design || typeof design !== 'object') return undefined;
  switch (unitPriceGroup(design).split('/')[0]) {
    case 'mech':
      return calculateMechCost(design as IMechCostUnit, priceOf);
    case 'vehicle':
      return (design as Partial<IVehicleCostUnit>).motionType
        ? calculateVehicleCost(design as IVehicleCostUnit, priceOf)
        : undefined;
    case 'supportVehicle':
      return calculateSupportVehicleCost(design, priceOf);
    case 'infantry':
      return calculateInfantryCost(design, priceOf);
    case 'battleArmor':
      return calculateBattleArmorCost(design, priceOf);
    case 'protoMech':
      return calculateProtoMechCost(design, priceOf);
    case 'fighter':
      return calculateAeroCost(design, priceOf);
    case 'smallCraft':
    case 'dropShip':
    case 'jumpShip':
    case 'warShip':
    case 'spaceStation':
      return calculateLargeCraftCost(design, priceOf);
    default:
      return undefined;
  }
}

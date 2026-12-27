/** The price of any design, by what kind of unit it is. */
import { unitPriceGroup } from '@/types/campaign/options/priceGroups';

import type { ILargeCraftUnit } from './largeCraftUnit';
import type { EquipmentPriceLookup } from './priceLookup';

import { calculateAeroCost } from './aeroCost';
import { calculateBattleArmorCost } from './battleArmorCost';
import { calculateDropShipCost } from './dropShipCost';
import { calculateInfantryCost } from './infantryCost';
import { calculateJumpShipCost } from './jumpShipCost';
import {
  calculateMechCost,
  type IMechCostUnit,
  type IUnitCost,
} from './mechCost';
import { calculateProtoMechCost } from './protoMechCost';
import { calculateSmallCraftCost } from './smallCraftCost';
import { calculateSpaceStationCost } from './spaceStationCost';
import { calculateSupportVehicleCost } from './supportVehicleCost';
import { calculateVehicleCost, type IVehicleCostUnit } from './vehicleCost';
import { calculateWarShipCost } from './warShipCost';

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
      return calculateSmallCraftCost(design as ILargeCraftUnit, priceOf);
    case 'dropShip':
      return calculateDropShipCost(design as ILargeCraftUnit, priceOf);
    case 'jumpShip':
      return calculateJumpShipCost(design as ILargeCraftUnit, priceOf);
    case 'warShip':
      return calculateWarShipCost(design as ILargeCraftUnit, priceOf);
    case 'spaceStation':
      return calculateSpaceStationCost(design as ILargeCraftUnit, priceOf);
    default:
      return undefined;
  }
}

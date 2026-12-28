import type { CapitalShipBVType, IAerospaceBVInput } from './aerospaceBVTypes';

import {
  calculateLargeAerospaceDefenseOnly,
  type IDropShipBVUnit,
  type IDropShipDefensiveBVBreakdown,
} from './dropShipBV';

/** Capital families share the existing minimal large-aerospace defense facts. */
export interface ICapitalShipBVUnit
  extends
    Omit<IDropShipBVUnit, 'unitType'>,
    Pick<IAerospaceBVInput, 'defensiveEquipmentBV'> {
  readonly unitType: CapitalShipBVType;
}
export type ICapitalShipDefensiveBVBreakdown = IDropShipDefensiveBVBreakdown;

export function calculateCapitalShipDefensiveBV(
  unit: ICapitalShipBVUnit,
): ICapitalShipDefensiveBVBreakdown {
  return calculateLargeAerospaceDefenseOnly(
    'Capital ship',
    unit,
    unit.unitType,
    unit.defensiveEquipmentBV,
  );
}

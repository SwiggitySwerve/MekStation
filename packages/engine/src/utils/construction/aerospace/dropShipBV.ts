import type { HeatSinkType } from '@/types/construction/HeatSinkType';

import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { CapitalShipBVType } from './aerospaceBVTypes';

import { calculateAerospaceDefensiveBV } from './aerospaceBVCalculator';
import { assertLargeAerospaceDefenseInputs } from './aerospaceBVInputGuards';
import { resolveAerospaceArmorTypeKey } from './aerospaceBVUnitAdapter';

/** Minimal domain shape; both contract locations and capital arc mounts fit. */
export interface IDropShipBVUnit {
  readonly unitType: UnitType.DROPSHIP;
  readonly structuralIntegrity: number;
  readonly totalArmorPoints: number;
  readonly armorType?: string | number;
  readonly maxThrust?: number;
  readonly heatSinks?: { readonly type: HeatSinkType; readonly count: number };
  readonly cockpit?: string;
  readonly year?: number;
  readonly equipment?: readonly {
    readonly equipmentId: string;
    readonly location?: string;
    readonly arc?: string;
  }[];
}

export type IDropShipDefensiveBVBreakdown = ReturnType<
  typeof calculateAerospaceDefensiveBV
> & {
  readonly calculationScope: 'defensive-only';
  readonly offensive: undefined;
  readonly final: undefined;
};

/**
 * Defensive component of DropShip -> LargeAero -> Aero BV.
 * Complete composition lives in dropShipComplete.ts.
 */
export function calculateDropShipDefensiveBV(
  unit: IDropShipBVUnit,
): IDropShipDefensiveBVBreakdown {
  return calculateLargeAerospaceDefenseOnly(
    'DropShip',
    unit,
    UnitType.DROPSHIP,
  );
}

/** Defense-only result shared by the DropShip and capital ship entry points. */
export function calculateLargeAerospaceDefenseOnly(
  label: 'DropShip' | 'Capital ship',
  unit: Omit<IDropShipBVUnit, 'unitType'>,
  subType: UnitType.DROPSHIP | CapitalShipBVType,
  defensiveEquipmentBV?: number,
): IDropShipDefensiveBVBreakdown {
  assertLargeAerospaceDefenseInputs(label, unit);
  const defensive = calculateAerospaceDefensiveBV({
    subType,
    structuralIntegrity: unit.structuralIntegrity,
    totalArmorPoints: unit.totalArmorPoints,
    armorType: resolveAerospaceArmorTypeKey(unit.armorType),
    defensiveEquipmentBV,
    equipment: (unit.equipment ?? []).map((item) => ({
      id: item.equipmentId,
      location: item.location ?? item.arc ?? '',
    })),
  });
  return {
    ...defensive,
    calculationScope: 'defensive-only',
    offensive: undefined,
    final: undefined,
  };
}

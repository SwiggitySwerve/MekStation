import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { IBaseUnit } from '@/types/unit/BaseUnitInterfaces';

import { findBlkField } from '@/services/conversion/blkConstructionFields';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { UnitCategory } from '@/types/unit/UnitTypeHandler';
import {
  hasNativeBlkHeader,
  incompleteSourceMassReason,
  measureBlkSourceMass,
} from '@/utils/construction/blkSourceMass';

/** A typed editor record without native tags has a separate construction path. */
export function withNativeConstruction<T extends IBaseUnit>(
  unit: T,
  document: IBlkDocument,
  category: UnitCategory,
): T {
  const aerospace = category === UnitCategory.AEROSPACE;
  const personnel =
    unit.unitType === UnitType.INFANTRY ||
    unit.unitType === UnitType.BATTLE_ARMOR;
  if (!aerospace && !personnel) return unit;
  if (!hasNativeBlkHeader(document)) {
    // Sparse support-vehicle projections still carry type-specific limits.
    return aerospace && findBlkField(document.rawTags, 'tonnage')
      ? { ...unit, nativeAerospaceConstruction: document }
      : unit;
  }

  const mass = measureBlkSourceMass(document);
  if (!mass) return unit;
  const { weightRounded, weightDesign } = mass;
  // The source and diagnostics remain available for repair. An unavailable
  // calculation must not look like a design with exactly zero capacity left.
  return {
    ...unit,
    ...(aerospace
      ? { nativeAerospaceConstruction: document }
      : { nativePersonnelConstruction: document }),
    ...(mass.family === 'infantry' && weightDesign !== undefined
      ? { tonnage: weightDesign }
      : {}),
    totalWeight: weightRounded ?? Number.NaN,
    remainingTonnage:
      weightRounded !== undefined && weightDesign !== undefined
        ? weightDesign - weightRounded
        : Number.NaN,
  };
}

/** The number-only handler contract cannot encode a partial measurement. */
export function nativeConstructionWeight(unit: IBaseUnit): number | undefined {
  const source =
    unit.nativeAerospaceConstruction ?? unit.nativePersonnelConstruction;
  if (!source || !hasNativeBlkHeader(source)) return undefined;
  const mass = measureBlkSourceMass(source);
  if (!mass)
    throw new Error(
      `Unsupported native construction family: ${source.unitType}`,
    );
  const reason = incompleteSourceMassReason(mass);
  if (mass.weightRounded === undefined || reason) {
    throw new Error(`Construction weight unavailable: ${reason}`);
  }
  return mass.weightRounded;
}

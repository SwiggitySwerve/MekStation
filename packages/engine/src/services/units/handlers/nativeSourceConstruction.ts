import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { IBaseUnit } from '@/types/unit/BaseUnitInterfaces';

import { findBlkField } from '@/services/conversion/blkConstructionFields';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { UnitCategory } from '@/types/unit/UnitTypeHandler';
import {
  constructionCharge,
  hasNativeBlkHeader,
  incompleteSourceMassReason,
  measureBlkSourceMass,
} from '@/utils/construction/blkSourceMass';
import { assessUnitWeight } from '@/utils/validation/unitWeight';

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
  const { weightDesign } = mass;
  const charge = constructionCharge(mass);
  // The source and diagnostics remain available for repair. An unavailable
  // calculation must not look like a design with exactly zero capacity left.
  if (mass.family === 'infantry') {
    // MegaMek 48fcb2f64 ConvInfantry.java:2153-2155, TestInfantry.java:176-307,550-553:
    // Conventional Infantry derives its own carrying mass without an independent
    // chassis budget, so local tonnage/totalWeight both use carryingTons and
    // remainingTonnage is 0 (or NaN when unavailable).
    const carrying =
      charge !== undefined && Number.isFinite(charge) ? charge : undefined;
    return {
      ...unit,
      nativePersonnelConstruction: document,
      tonnage: carrying ?? Number.NaN,
      totalWeight: carrying ?? Number.NaN,
      remainingTonnage: carrying !== undefined ? 0 : Number.NaN,
    };
  }
  return {
    ...unit,
    ...(aerospace
      ? { nativeAerospaceConstruction: document }
      : { nativePersonnelConstruction: document }),
    totalWeight: charge ?? Number.NaN,
    remainingTonnage:
      charge !== undefined && weightDesign !== undefined
        ? assessUnitWeight(charge, weightDesign, {
            unitType: document.unitType,
          }).remaining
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
  const charge = constructionCharge(mass);
  if (charge === undefined || !Number.isFinite(charge) || reason) {
    throw new Error(
      `Construction weight unavailable: ${reason ?? 'invalid mass'}`,
    );
  }
  return charge;
}

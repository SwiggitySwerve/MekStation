import { getFamilyForUnitType } from '@/services/units/unitLoaderService/definitionTypes';
import { isMechUnit } from '@/types/unit/BaseUnitInterfaces';
import { isUnitFamily, type UnitFamily } from '@/types/unit/UnitIndex';

export function familyForUnitType(unitType: unknown): UnitFamily | undefined {
  if (typeof unitType !== 'string' || unitType.trim().length === 0) {
    return undefined;
  }
  const canonicalFamily = getFamilyForUnitType(unitType);
  if (canonicalFamily) {
    return canonicalFamily;
  }
  if (isMechUnit({ unitType }) || unitType === 'Biped' || unitType === 'Quad') {
    return 'battlemechs';
  }
  return undefined;
}

/**
 * Resolve a design payload's unit family using explicit `family` and/or
 * `unitType`. Throws on invalid `family` values or conflicting `(family,
 * unitType)` metadata so callers fail closed. `rowUnitType`, the type column of
 * a stored row, answers only for a payload that names neither.
 */
export function resolveDesignFamily(
  design: Record<string, unknown>,
  rowUnitType?: unknown,
): UnitFamily | undefined {
  let explicitFamily: UnitFamily | undefined;
  if (Object.hasOwn(design, 'family') && design.family !== undefined) {
    if (!isUnitFamily(design.family)) {
      throw new Error(`Invalid unit family: ${String(design.family)}`);
    }
    explicitFamily = design.family;
  }

  const rawUnitType = design.unitType;
  const hasPayloadUnitType =
    typeof rawUnitType === 'string' && rawUnitType.trim().length > 0;
  const unitTypeFamily = familyForUnitType(rawUnitType);

  if (
    explicitFamily !== undefined &&
    unitTypeFamily !== undefined &&
    explicitFamily !== unitTypeFamily
  ) {
    throw new Error(
      `Unit family "${explicitFamily}" conflicts with unitType "${String(rawUnitType)}" (${unitTypeFamily})`,
    );
  }

  if (explicitFamily !== undefined) {
    return explicitFamily;
  }
  if (unitTypeFamily !== undefined) {
    return unitTypeFamily;
  }
  if (hasPayloadUnitType) {
    return undefined;
  }
  return familyForUnitType(rowUnitType) ?? 'battlemechs';
}

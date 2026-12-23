import { WeightClass } from '@/types/enums/WeightClass';
import { getBattleArmorUnitWeightClass } from '@/utils/construction/battlearmor/weightClass';
import { getProtoUnitWeightClass } from '@/utils/construction/protomech/weightClass';

import { getFamilyForUnitType } from './unitLoaderService/definitionTypes';

/**
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * EntityWeightClass.java:154-155,178-184,325-326,397-402, BattleArmor.java:1200-1207.
 * A saved editor supplies the suit class used on reopen. A squad's transport
 * tonnage cannot recover a class missing from an older index.
 */
export function getPersonnelUnitWeightClass(
  unitType: string | undefined,
  tonnage: number,
  weightClass?: unknown,
  editorWeightClass?: unknown,
): WeightClass | undefined {
  if (unitType === undefined) return undefined;
  switch (getFamilyForUnitType(unitType)) {
    case 'infantry':
      return WeightClass.LIGHT;
    case 'battlearmor':
      return (
        getBattleArmorUnitWeightClass(editorWeightClass) ??
        getBattleArmorUnitWeightClass(weightClass)
      );
    case 'protomechs':
      return Number.isFinite(tonnage) && tonnage > 0
        ? getProtoUnitWeightClass(tonnage)
        : undefined;
    default:
      return undefined;
  }
}

export interface UnitWeightClassStep {
  readonly maxTonnage: number;
  readonly weightClass: WeightClass;
}

export function getThresholdWeightClass(
  tonnage: number,
  steps: readonly UnitWeightClassStep[],
  fallback: WeightClass,
): WeightClass {
  return (
    steps.find((step) => tonnage <= step.maxTonnage)?.weightClass ?? fallback
  );
}

const STANDARD_WEIGHT_CLASS_STEPS: readonly UnitWeightClassStep[] = [
  { maxTonnage: 35, weightClass: WeightClass.LIGHT },
  { maxTonnage: 55, weightClass: WeightClass.MEDIUM },
  { maxTonnage: 75, weightClass: WeightClass.HEAVY },
];

export function getUnitIndexWeightClass(tonnage: number): WeightClass {
  return getThresholdWeightClass(
    tonnage,
    STANDARD_WEIGHT_CLASS_STEPS,
    WeightClass.ASSAULT,
  );
}

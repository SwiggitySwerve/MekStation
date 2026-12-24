/** Calculations shared by the construction and validation services. */
import {
  type ArmorCalculationSource,
  calculateArmorTonnage,
} from '@/services/units/unitLoaderService/armorCalculations';
import {
  mapArmorAllocation,
  mapArmorType,
  mapEngineType,
  mapGyroType,
  mapHeatSinkType,
} from '@/services/units/unitLoaderService/componentMappers';
import { getTotalAllocatedArmor } from '@/types/construction/ArmorAllocation';
import { getStructurePoints } from '@/types/construction/InternalStructureType';
import { calculateEngineWeight } from '@/utils/construction/engineCalculations';
import { calculateGyroWeight } from '@/utils/construction/gyroCalculations';
import { calculateHeatSinkWeight } from '@/utils/construction/heatSinkCalculations';

import type { IEditableMech } from './editableMech.types';

import {
  COCKPIT_WEIGHT_STANDARD,
  STRUCTURE_WEIGHT_PERCENT,
} from './constructionConstants';

function currentAllocation(mech: IEditableMech) {
  const a = mech.armorAllocation;
  return mapArmorAllocation({
    ...a,
    centerTorso: { front: a.centerTorso, rear: a.centerTorsoRear },
    leftTorso: { front: a.leftTorso, rear: a.leftTorsoRear },
    rightTorso: { front: a.rightTorso, rear: a.rightTorsoRear },
  });
}

export function calculateTotalArmorPoints(mech: IEditableMech): number {
  return getTotalAllocatedArmor(currentAllocation(mech), mech.configuration);
}

/**
 * Use explicit uniform paid armor tonnage when present (`TestEntity.java:584-586,1017-1021`);
 * otherwise fall back to current allocated points (and always allocated points for patchwork).
 */
export function calculateEditableArmorWeight(mech: IEditableMech): number {
  const source =
    mech.armorType === mech.bvContext?.types.armorType
      ? mech.bvContext?.source
      : undefined;
  const baseArmorSource: ArmorCalculationSource = source?.armor ?? {
    type: mech.armorType,
  };
  const armorSource: ArmorCalculationSource =
    mech.armorTonnage !== undefined
      ? { ...baseArmorSource, paidTonnage: mech.armorTonnage }
      : baseArmorSource;
  return calculateArmorTonnage(
    currentAllocation(mech),
    mapArmorType(mech.armorType, mech.techBase),
    mech.configuration,
    armorSource,
    source?.criticalSlots,
  );
}

/** Both the displayed total and the overweight check use this component sum. */
export function calculateEditableComponentWeight(mech: IEditableMech): number {
  const engineType = mapEngineType(mech.engineType, mech.techBase);
  return (
    mech.tonnage * STRUCTURE_WEIGHT_PERCENT +
    calculateEngineWeight(mech.engineRating, engineType) +
    calculateGyroWeight(mech.engineRating, mapGyroType(mech.gyroType)) +
    COCKPIT_WEIGHT_STANDARD +
    calculateEditableArmorWeight(mech) +
    calculateHeatSinkWeight(
      mech.heatSinkCount,
      mapHeatSinkType(mech.heatSinkType),
      engineType,
    )
  );
}

/**
 * Calculate maximum armor points from internal structure
 * Per TechManual: max armor = 2 × structure points (head = 9)
 */
export function calculateMaxArmorPoints(tonnage: number): number {
  const locations = [
    'head',
    'centerTorso',
    'leftTorso',
    'rightTorso',
    'leftArm',
    'rightArm',
    'leftLeg',
    'rightLeg',
  ];
  let maxArmor = 0;

  for (const location of locations) {
    if (location === 'head') {
      maxArmor += 9; // Head max is always 9
    } else {
      const structure = getStructurePoints(tonnage, location);
      maxArmor += structure * 2;
    }
  }

  return maxArmor;
}

/**
 * Extract jump MP from equipment
 */
export function extractJumpMP(mech: IEditableMech): number {
  const jumpJetIds = [
    'jump-jet',
    'jump-jet-light',
    'jump-jet-medium',
    'jump-jet-heavy',
    'improved-jump-jet',
    'improved-jump-jet-light',
    'improved-jump-jet-medium',
    'improved-jump-jet-heavy',
  ];
  return mech.equipment.filter((eq) =>
    jumpJetIds.some((id) =>
      eq.equipmentId.toLowerCase().includes(id.toLowerCase()),
    ),
  ).length;
}

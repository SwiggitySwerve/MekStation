/** Calculations shared by the construction and validation services. */
import { calculateArmorTonnage } from '@/services/units/unitLoaderService/armorCalculations';
import {
  mapArmorAllocation,
  mapArmorType,
} from '@/services/units/unitLoaderService/componentMappers';
import { getTotalAllocatedArmor } from '@/types/construction/ArmorAllocation';
import { getStructurePoints } from '@/types/construction/InternalStructureType';

import { IEditableMech } from './editableMech.types';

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

/** Use the current points, even while the material comes from the original grid. */
export function calculateEditableArmorWeight(mech: IEditableMech): number {
  const source =
    mech.armorType === mech.bvContext?.types.armorType
      ? mech.bvContext?.source
      : undefined;
  return calculateArmorTonnage(
    currentAllocation(mech),
    mapArmorType(mech.armorType, mech.techBase),
    mech.configuration,
    source?.armor ?? { type: mech.armorType },
    source?.criticalSlots,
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

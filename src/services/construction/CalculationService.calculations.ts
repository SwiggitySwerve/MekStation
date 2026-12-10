import { getStructurePoints } from '@/types/construction/InternalStructureType';
/**
 * Calculation Service - Calculation Logic
 *
 * Complex calculation methods extracted from CalculationService.
 */
import {
  MechConfiguration,
  getLocationsForConfig,
} from '@/types/construction/MechConfigurationSystem';
import { calculateFrankenStructurePoints } from '@/utils/construction/structureCalculations';

import { IEditableMech } from './MechBuilderService';

/**
 * Calculate total structure points for the mech
 */
export function calculateTotalStructurePoints(mech: IEditableMech): number {
  const config = mech.configuration ?? MechConfiguration.BIPED;
  if (mech.frankenStructure?.locationTonnage) {
    return calculateFrankenStructurePoints(
      mech.tonnage,
      config,
      mech.frankenStructure.locationTonnage,
    );
  }
  return getLocationsForConfig(config).reduce(
    (total, location) => total + getStructurePoints(mech.tonnage, location),
    0,
  );
}

/**
 * Calculate total armor points from allocation
 */
export function calculateTotalArmorPoints(mech: IEditableMech): number {
  const a = mech.armorAllocation;
  const core =
    a.head +
    a.centerTorso +
    a.centerTorsoRear +
    a.leftTorso +
    a.leftTorsoRear +
    a.rightTorso +
    a.rightTorsoRear;
  if (
    mech.configuration === MechConfiguration.QUAD ||
    mech.configuration === MechConfiguration.QUADVEE
  ) {
    return (
      core +
      (a.frontLeftLeg ?? 0) +
      (a.frontRightLeg ?? 0) +
      (a.rearLeftLeg ?? 0) +
      (a.rearRightLeg ?? 0)
    );
  }
  return (
    core +
    a.leftArm +
    a.rightArm +
    a.leftLeg +
    a.rightLeg +
    (mech.configuration === MechConfiguration.TRIPOD ? (a.centerLeg ?? 0) : 0)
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

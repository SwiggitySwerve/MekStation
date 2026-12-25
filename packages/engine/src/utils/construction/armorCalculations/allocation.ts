import { MechLocation } from '@/types/construction/MechConfigurationSystem';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { ARMOR_RATIOS } from '@/utils/armor/armorRatios';

import type { ArmorAllocationResult } from './types';

import { getMaxArmorForLocation, getMaxHeadArmor } from './limits';

/**
 * Calculate optimal armor allocation for any mech configuration
 *
 * Simplified 3-phase algorithm:
 * 1. Initial spread: Head gets 25%, body proportional to max capacity
 * 2. Symmetric remainder: Distribute to symmetric pairs first
 * 3. Apply splits: Front/rear for torsos (75% front / 25% rear)
 *
 * @param availablePoints - Total armor points to distribute
 * @param tonnage - Mech tonnage (determines max per location)
 * @param configuration - Mech configuration (defaults to Biped)
 * @returns Optimal armor allocation for the configuration
 */
export function calculateOptimalArmorAllocation(
  availablePoints: number,
  tonnage: number,
  configuration?: MechConfiguration,
): ArmorAllocationResult {
  switch (configuration) {
    case MechConfiguration.QUAD:
    case MechConfiguration.QUADVEE: {
      const { legs, otherLimbs, ...shared } = spreadArmor(
        availablePoints,
        tonnage,
        MechLocation.FRONT_LEFT_LEG,
        MechLocation.REAR_LEFT_LEG,
      );
      return {
        ...shared,
        frontLeftLeg: legs,
        frontRightLeg: legs,
        rearLeftLeg: otherLimbs,
        rearRightLeg: otherLimbs,
      };
    }
    default: {
      const { legs, otherLimbs, ...shared } = spreadArmor(
        availablePoints,
        tonnage,
        'leftLeg',
        'leftArm',
        configuration === MechConfiguration.TRIPOD
          ? MechLocation.CENTER_LEG
          : undefined,
      );
      return {
        ...shared,
        leftArm: otherLimbs,
        rightArm: otherLimbs,
        leftLeg: legs,
        rightLeg: legs,
      };
    }
  }
}

/** The armor of one location, or of each location of a left/right pair. */
interface ArmorShare {
  points: number;
  readonly maximum: number;
  readonly locations: 1 | 2;
}

/**
 * Spreads the points over head, torsos, two limb pairs and a tripod's center
 * leg. `legs` and `otherLimbs` are the points of each limb of a pair.
 */
function spreadArmor(
  availablePoints: number,
  tonnage: number,
  legLocation: string,
  otherLimbLocation: string,
  centerLegLocation?: string,
): ArmorAllocationResult & {
  readonly legs: number;
  readonly otherLimbs: number;
} {
  const share = (maximum: number, locations: 1 | 2): ArmorShare => ({
    points: 0,
    maximum,
    locations,
  });
  const maximumOf = (location: string) =>
    getMaxArmorForLocation(tonnage, location);

  const head = share(getMaxHeadArmor(tonnage), 1);
  const sideTorsos = share(maximumOf('leftTorso'), 2);
  const legs = share(maximumOf(legLocation), 2);
  const otherLimbs = share(maximumOf(otherLimbLocation), 2);
  const centerLeg = share(
    centerLegLocation === undefined ? 0 : maximumOf(centerLegLocation),
    1,
  );
  const centerTorso = share(maximumOf('centerTorso'), 1);
  // The order in which leftover points are handed out; the head comes last.
  const body = [sideTorsos, legs, otherLimbs, centerLeg, centerTorso];

  const maxBodyArmor = body.reduce(
    (sum, { maximum, locations }) => sum + maximum * locations,
    0,
  );
  const points = Math.min(availablePoints, head.maximum + maxBodyArmor);

  head.points = Math.min(Math.floor(points * 0.25), head.maximum);
  const bodyPoints = points - head.points;
  for (const part of body) {
    part.points = Math.floor((bodyPoints * part.maximum) / maxBodyArmor);
  }

  const all = [...body, head];
  const allocatedPoints = () =>
    all.reduce((sum, part) => sum + part.points * part.locations, 0);
  let remaining = points - allocatedPoints();
  for (const part of all) {
    while (remaining >= part.locations && part.points < part.maximum) {
      part.points++;
      remaining -= part.locations;
    }
  }

  // MegaMekLab uses 75% front / 25% rear for all torsos (CT, LT, RT)
  const centerTorsoRear = Math.round(centerTorso.points * ARMOR_RATIOS.REAR);
  const sideTorsoRear = Math.round(sideTorsos.points * ARMOR_RATIOS.REAR);
  const totalAllocated = allocatedPoints();

  return {
    head: head.points,
    centerTorsoFront: centerTorso.points - centerTorsoRear,
    centerTorsoRear,
    leftTorsoFront: sideTorsos.points - sideTorsoRear,
    leftTorsoRear: sideTorsoRear,
    rightTorsoFront: sideTorsos.points - sideTorsoRear,
    rightTorsoRear: sideTorsoRear,
    leftArm: 0,
    rightArm: 0,
    leftLeg: 0,
    rightLeg: 0,
    centerLeg: centerLeg.points,
    frontLeftLeg: 0,
    frontRightLeg: 0,
    rearLeftLeg: 0,
    rearRightLeg: 0,
    totalAllocated,
    unallocated: availablePoints - totalAllocated,
    legs: legs.points,
    otherLimbs: otherLimbs.points,
  };
}

/**
 * Standard front/rear armor distribution ratio
 * Based on BattleTech conventions: 75% front, 25% rear
 * @deprecated Use ARMOR_RATIOS from @/utils/armor/armorRatios instead
 */

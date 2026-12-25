import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { STRUCTURE_POINTS_TABLE } from '@/types/construction/InternalStructureType';
import { LOCATION_ABBREVIATION_MAP } from '@/types/construction/MechConfigurationSystem';
import { type IRecordSheetArmor, type ILocationArmor } from '@/types/printing';
import { getMaxHeadArmor } from '@/utils/construction/armorCalculations/limits';

import type { IUnitConfig } from './types';

import { frankenLocationPoints } from './dataExtractors.structure';
import { mechLimbs } from './mechLimbs';

export function extractArmor(unit: IUnitConfig): IRecordSheetArmor {
  const { armor, tonnage, configuration } = unit;
  const structurePoints =
    STRUCTURE_POINTS_TABLE[tonnage] || STRUCTURE_POINTS_TABLE[50];

  const baseLocations: ILocationArmor[] = [
    {
      location: MechLocation.HEAD,
      abbreviation: LOCATION_ABBREVIATION_MAP[MechLocation.HEAD],
      current: armor.allocation.head,
      // MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, TestMek.java:685-692, Mek.java:7167-7169.
      maximum: getMaxHeadArmor(tonnage),
    },
    {
      location: MechLocation.CENTER_TORSO,
      abbreviation: LOCATION_ABBREVIATION_MAP[MechLocation.CENTER_TORSO],
      current: armor.allocation.centerTorso,
      maximum: structurePoints.centerTorso * 2,
      rear: armor.allocation.centerTorsoRear,
      rearMaximum: structurePoints.centerTorso,
    },
    {
      location: MechLocation.LEFT_TORSO,
      abbreviation: LOCATION_ABBREVIATION_MAP[MechLocation.LEFT_TORSO],
      current: armor.allocation.leftTorso,
      maximum: structurePoints.sideTorso * 2,
      rear: armor.allocation.leftTorsoRear,
      rearMaximum: structurePoints.sideTorso,
    },
    {
      location: MechLocation.RIGHT_TORSO,
      abbreviation: LOCATION_ABBREVIATION_MAP[MechLocation.RIGHT_TORSO],
      current: armor.allocation.rightTorso,
      maximum: structurePoints.sideTorso * 2,
      rear: armor.allocation.rightTorsoRear,
      rearMaximum: structurePoints.sideTorso,
    },
  ];

  // Only these may be absent. An absent arm or leg stays undefined, which
  // armorValueGuard.ts refuses to print.
  const {
    frontLeftLeg = 0,
    frontRightLeg = 0,
    rearLeftLeg = 0,
    rearRightLeg = 0,
    centerLeg = 0,
  } = armor.allocation;
  const limbArmor = {
    ...armor.allocation,
    frontLeftLeg,
    frontRightLeg,
    rearLeftLeg,
    rearRightLeg,
    centerLeg,
  };
  const limbLocations = mechLimbs(configuration).map(
    ({ location, abbreviation, armorKey, part }): ILocationArmor => ({
      location,
      abbreviation,
      current: limbArmor[armorKey],
      maximum: structurePoints[part] * 2,
    }),
  );

  const locations = [...baseLocations, ...limbLocations].map((entry) => {
    const points = frankenLocationPoints(unit, entry.abbreviation);
    // The head's limit does not follow from its structure.
    return points === undefined ||
      entry.abbreviation === LOCATION_ABBREVIATION_MAP[MechLocation.HEAD]
      ? entry
      : {
          ...entry,
          maximum: points * 2,
          ...(entry.rearMaximum === undefined ? {} : { rearMaximum: points }),
        };
  });

  const totalPoints = locations.reduce((sum, loc) => {
    return sum + loc.current + (loc.rear || 0);
  }, 0);

  return {
    type: armor.type,
    totalPoints,
    locations,
  };
}

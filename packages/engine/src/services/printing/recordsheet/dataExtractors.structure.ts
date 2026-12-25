import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { STRUCTURE_POINTS_TABLE } from '@/types/construction/InternalStructureType';
import { LOCATION_ABBREVIATION_MAP } from '@/types/construction/MechConfigurationSystem';
import {
  type IRecordSheetStructure,
  type ILocationStructure,
} from '@/types/printing';
import { getBattleMechLocationStructurePoints } from '@/utils/construction/armorCalculations/limits';

import type { IUnitConfig } from './types';

import { mechLimbs } from './mechLimbs';

/**
 * The structure points of a FrankenMek location, from the tonnage it was built
 * for (Mek.java:1130-1135); undefined for any other 'Mech.
 */
export function frankenLocationPoints(
  { tonnage, structure }: IUnitConfig,
  abbreviation: string,
): number | undefined {
  return structure.locationTonnage
    ? getBattleMechLocationStructurePoints(tonnage, abbreviation, {
        frankenStructure: structure,
      })
    : undefined;
}

export function extractStructure(unit: IUnitConfig): IRecordSheetStructure {
  const structurePoints =
    STRUCTURE_POINTS_TABLE[unit.tonnage] || STRUCTURE_POINTS_TABLE[50];

  const baseLocations: ILocationStructure[] = [
    {
      location: MechLocation.HEAD,
      abbreviation: LOCATION_ABBREVIATION_MAP[MechLocation.HEAD],
      points: structurePoints.head,
    },
    {
      location: MechLocation.CENTER_TORSO,
      abbreviation: LOCATION_ABBREVIATION_MAP[MechLocation.CENTER_TORSO],
      points: structurePoints.centerTorso,
    },
    {
      location: MechLocation.LEFT_TORSO,
      abbreviation: LOCATION_ABBREVIATION_MAP[MechLocation.LEFT_TORSO],
      points: structurePoints.sideTorso,
    },
    {
      location: MechLocation.RIGHT_TORSO,
      abbreviation: LOCATION_ABBREVIATION_MAP[MechLocation.RIGHT_TORSO],
      points: structurePoints.sideTorso,
    },
  ];

  const limbLocations = mechLimbs(unit.configuration).map(
    ({ location, abbreviation, part }): ILocationStructure => ({
      location,
      abbreviation,
      points: structurePoints[part],
    }),
  );

  const locations = [...baseLocations, ...limbLocations].map((entry) => ({
    ...entry,
    points: frankenLocationPoints(unit, entry.abbreviation) ?? entry.points,
  }));
  const totalPoints = locations.reduce((sum, loc) => sum + loc.points, 0);

  return {
    type: unit.structure.type,
    totalPoints,
    locations,
  };
}

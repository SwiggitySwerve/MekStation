import { getLocationsForConfiguration } from '@/utils/mech/mechLocationRegistry';

import type { ILAMModeDefinition } from './MechConfigTypes';

import { LAM_FIGHTER_ARMOR_MAPPING } from './lamConfig';
import { getLocationAbbreviation } from './mechConfigHelpers';
import { MechConfiguration, type MechLocation } from './MechConfigTypes';

export const configurationRegistry = {
  getLocationDefinitions: (
    type: MechConfiguration,
  ): readonly { id: MechLocation; abbreviation: string }[] =>
    getLocationsForConfiguration(type).map((id) => ({
      id,
      abbreviation: getLocationAbbreviation(id),
    })),

  getValidLocations: (type: MechConfiguration): MechLocation[] => [
    ...getLocationsForConfiguration(type),
  ],

  isQuadConfiguration: (type: MechConfiguration): boolean =>
    type === MechConfiguration.QUAD || type === MechConfiguration.QUADVEE,

  getFighterArmorMapping: (
    type: MechConfiguration,
  ): ILAMModeDefinition['armorLocationMapping'] =>
    type === MechConfiguration.LAM ? LAM_FIGHTER_ARMOR_MAPPING : undefined,

  getMaxTonnage: (type: MechConfiguration): number | undefined =>
    type === MechConfiguration.LAM ? 55 : undefined,
};

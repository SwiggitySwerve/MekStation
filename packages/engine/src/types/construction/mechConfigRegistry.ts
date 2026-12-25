import type {
  ILocationDefinition,
  ILAMModeDefinition,
  IQuadVeeModeDefinition,
  IMechConfigurationDefinition,
} from './MechConfigTypes';

import { BIPED_CONFIGURATION } from './bipedConfig';
import { LAM_CONFIGURATION } from './lamConfig';
import {
  MechConfiguration,
  type MechLocation,
  LAMMode,
  type QuadVeeMode,
  QUADVEE_MODES,
} from './MechConfigTypes';
import { QUAD_CONFIGURATION } from './quadConfig';
import { QUADVEE_CONFIGURATION } from './quadVeeConfig';
import { TRIPOD_CONFIGURATION } from './tripodConfig';

const configurations = new Map<MechConfiguration, IMechConfigurationDefinition>(
  [
    [MechConfiguration.BIPED, BIPED_CONFIGURATION],
    [MechConfiguration.QUAD, QUAD_CONFIGURATION],
    [MechConfiguration.TRIPOD, TRIPOD_CONFIGURATION],
    [MechConfiguration.LAM, LAM_CONFIGURATION],
    [MechConfiguration.QUADVEE, QUADVEE_CONFIGURATION],
  ],
);

function getConfiguration(
  type: MechConfiguration,
): IMechConfigurationDefinition {
  return configurations.get(type) ?? BIPED_CONFIGURATION;
}

function getModes(
  type: MechConfiguration,
): readonly ILAMModeDefinition[] | undefined {
  return getConfiguration(type).modes;
}

function getModeDefinition(
  type: MechConfiguration,
  mode: LAMMode,
): ILAMModeDefinition | undefined {
  const modes = getModes(type);
  return modes?.find((m) => m.mode === mode);
}

export const configurationRegistry = {
  getConfiguration,

  getAllConfigurations: (): IMechConfigurationDefinition[] =>
    Array.from(configurations.values()),

  getLocationDefinitions: (
    type: MechConfiguration,
  ): readonly ILocationDefinition[] => getConfiguration(type).locations,

  getLocationDefinition: (
    type: MechConfiguration,
    location: MechLocation,
  ): ILocationDefinition | undefined =>
    getConfiguration(type).locations.find((loc) => loc.id === location),

  hasLocation: (type: MechConfiguration, location: MechLocation): boolean =>
    getConfiguration(type).locations.some((loc) => loc.id === location),

  getValidLocations: (type: MechConfiguration): MechLocation[] =>
    getConfiguration(type).locations.map((loc) => loc.id),

  getDiagramComponentName: (type: MechConfiguration): string =>
    getConfiguration(type).diagramComponentName,

  isQuadConfiguration: (type: MechConfiguration): boolean =>
    type === MechConfiguration.QUAD || type === MechConfiguration.QUADVEE,

  isTransformingConfiguration: (type: MechConfiguration): boolean =>
    type === MechConfiguration.LAM || type === MechConfiguration.QUADVEE,

  isLAMConfiguration: (type: MechConfiguration): boolean =>
    type === MechConfiguration.LAM,

  getModes,

  getModeDefinition,

  getFighterArmorMapping: (
    type: MechConfiguration,
  ): ILAMModeDefinition['armorLocationMapping'] =>
    getModeDefinition(type, LAMMode.FIGHTER)?.armorLocationMapping,

  isQuadVeeConfiguration: (type: MechConfiguration): boolean =>
    type === MechConfiguration.QUADVEE,

  getQuadVeeModes: (): readonly IQuadVeeModeDefinition[] => QUADVEE_MODES,

  getQuadVeeModeDefinition: (
    mode: QuadVeeMode,
  ): IQuadVeeModeDefinition | undefined =>
    QUADVEE_MODES.find((m) => m.mode === mode),

  getRequiredEquipment: (
    type: MechConfiguration,
  ): NonNullable<IMechConfigurationDefinition['requiredEquipment']> =>
    getConfiguration(type).requiredEquipment ?? [],

  getProhibitedEquipment: (type: MechConfiguration): readonly string[] =>
    getConfiguration(type).prohibitedEquipment,

  getMaxTonnage: (type: MechConfiguration): number | undefined =>
    type === MechConfiguration.LAM ? 55 : undefined,
};

import type { IMechConfigurationDefinition } from './MechConfigTypes';

import {
  createBipedLimbDefinitions,
  createStandardTorsoLocationDefinitions,
} from './bipedConfig';
import { createLocationDef, LEG_ACTUATORS } from './mechConfigHelpers';
import { MechConfiguration, MechLocation } from './MechConfigTypes';

export const TRIPOD_CONFIGURATION: IMechConfigurationDefinition = {
  id: MechConfiguration.TRIPOD,
  displayName: 'Tripod',
  description: 'Three-legged BattleMech with arms and center leg',
  locations: [
    ...createStandardTorsoLocationDefinitions(),
    ...createBipedLimbDefinitions(),
    createLocationDef(MechLocation.CENTER_LEG, 'Center Leg', 'CL', 6, {
      isLimb: true,
      actuators: LEG_ACTUATORS,
      transfersTo: MechLocation.CENTER_TORSO,
    }),
  ],
  mountingRules: [],
  prohibitedEquipment: [],
  baseMovementModifier: 0,
  diagramComponentName: 'TripodArmorDiagram',
};

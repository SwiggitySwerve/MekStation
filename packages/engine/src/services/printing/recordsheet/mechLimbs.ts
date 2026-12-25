import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { LOCATION_ABBREVIATION_MAP } from '@/types/construction/MechConfigurationSystem';

import type { IUnitConfig } from './types';

import { getMechType } from './mechTypeUtils';

/** One limb of a record sheet: its printed names, armor key and structure row. */
interface MechLimb {
  readonly location: string;
  readonly abbreviation: string;
  readonly armorKey: keyof IUnitConfig['armor']['allocation'];
  readonly part: 'arm' | 'leg';
}

const BIPED_LIMBS: readonly MechLimb[] = [
  {
    location: MechLocation.LEFT_ARM,
    abbreviation: LOCATION_ABBREVIATION_MAP[MechLocation.LEFT_ARM],
    armorKey: 'leftArm',
    part: 'arm',
  },
  {
    location: MechLocation.RIGHT_ARM,
    abbreviation: LOCATION_ABBREVIATION_MAP[MechLocation.RIGHT_ARM],
    armorKey: 'rightArm',
    part: 'arm',
  },
  {
    location: MechLocation.LEFT_LEG,
    abbreviation: LOCATION_ABBREVIATION_MAP[MechLocation.LEFT_LEG],
    armorKey: 'leftLeg',
    part: 'leg',
  },
  {
    location: MechLocation.RIGHT_LEG,
    abbreviation: LOCATION_ABBREVIATION_MAP[MechLocation.RIGHT_LEG],
    armorKey: 'rightLeg',
    part: 'leg',
  },
];

const TRIPOD_LIMBS: readonly MechLimb[] = [
  ...BIPED_LIMBS,
  {
    location: MechLocation.CENTER_LEG,
    abbreviation: LOCATION_ABBREVIATION_MAP[MechLocation.CENTER_LEG],
    armorKey: 'centerLeg',
    part: 'leg',
  },
];

const QUAD_LIMBS: readonly MechLimb[] = [
  {
    location: 'Front Left Leg',
    abbreviation: 'FLL',
    armorKey: 'frontLeftLeg',
    part: 'leg',
  },
  {
    location: 'Front Right Leg',
    abbreviation: 'FRL',
    armorKey: 'frontRightLeg',
    part: 'leg',
  },
  {
    location: 'Rear Left Leg',
    abbreviation: 'RLL',
    armorKey: 'rearLeftLeg',
    part: 'leg',
  },
  {
    location: 'Rear Right Leg',
    abbreviation: 'RRL',
    armorKey: 'rearRightLeg',
    part: 'leg',
  },
];

/** The limbs a 'Mech's sheet lists after head and torsos, in print order. */
export function mechLimbs(configuration: string): readonly MechLimb[] {
  switch (getMechType(configuration)) {
    case 'quad':
    case 'quadvee':
      return QUAD_LIMBS;
    case 'tripod':
      return TRIPOD_LIMBS;
    default:
      return BIPED_LIMBS;
  }
}

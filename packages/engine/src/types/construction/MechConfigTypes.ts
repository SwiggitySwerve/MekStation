/**
 * Mech Configuration System - Shared Types
 *
 * Type definitions and enums shared across all mech configuration modules.
 */

import { MechConfiguration } from '../unit/BattleMechInterfaces';
import { MechLocation } from './CriticalSlotAllocation';

// Re-export for convenience
export { MechLocation, MechConfiguration };

/**
 * Biped-only locations (for backward compatibility with existing code)
 */
export type BipedLocation =
  | MechLocation.HEAD
  | MechLocation.CENTER_TORSO
  | MechLocation.LEFT_TORSO
  | MechLocation.RIGHT_TORSO
  | MechLocation.LEFT_ARM
  | MechLocation.RIGHT_ARM
  | MechLocation.LEFT_LEG
  | MechLocation.RIGHT_LEG;

/**
 * All biped locations as an array
 */
const BIPED_LOCATION_VALUES: BipedLocation[] = [
  MechLocation.HEAD,
  MechLocation.CENTER_TORSO,
  MechLocation.LEFT_TORSO,
  MechLocation.RIGHT_TORSO,
  MechLocation.LEFT_ARM,
  MechLocation.RIGHT_ARM,
  MechLocation.LEFT_LEG,
  MechLocation.RIGHT_LEG,
];

/**
 * Check if a location is a biped location
 */
export function isBipedLocation(
  location: MechLocation,
): location is BipedLocation {
  return BIPED_LOCATION_VALUES.includes(location as BipedLocation);
}

/**
 * Actuator types
 */
export enum ActuatorType {
  // Arm actuators
  SHOULDER = 'Shoulder',
  UPPER_ARM = 'Upper Arm Actuator',
  LOWER_ARM = 'Lower Arm Actuator',
  HAND = 'Hand Actuator',

  // Leg actuators
  HIP = 'Hip',
  UPPER_LEG = 'Upper Leg Actuator',
  LOWER_LEG = 'Lower Leg Actuator',
  FOOT = 'Foot Actuator',
}

/**
 * LAM operating mode
 */
export enum LAMMode {
  MECH = 'Mech',
  AIRMECH = 'AirMech',
  FIGHTER = 'Fighter',
}

/**
 * LAM mode definition
 */
export interface ILAMModeDefinition {
  readonly mode: LAMMode;
  readonly displayName: string;
  readonly movementType: 'ground' | 'vtol' | 'aerospace';
  readonly weaponRestrictions: readonly string[];
  readonly armorLocationMapping?: Readonly<Record<MechLocation, MechLocation>>;
}

/**
 * QuadVee operating mode
 */
export enum QuadVeeMode {
  MECH = 'Mech',
  VEHICLE = 'Vehicle',
}

/**
 * QuadVee mode definition
 */
export interface IQuadVeeModeDefinition {
  readonly mode: QuadVeeMode;
  readonly displayName: string;
  readonly movementType: 'ground' | 'tracked';
  readonly description: string;
}

/**
 * QuadVee mode definitions
 */
export const QUADVEE_MODES: readonly IQuadVeeModeDefinition[] = [
  {
    mode: QuadVeeMode.MECH,
    displayName: 'Mech Mode',
    movementType: 'ground',
    description: 'Standard quad mech movement with legs',
  },
  {
    mode: QuadVeeMode.VEHICLE,
    displayName: 'Vehicle Mode',
    movementType: 'tracked',
    description: 'Tracked vehicle movement with wheels/treads',
  },
];

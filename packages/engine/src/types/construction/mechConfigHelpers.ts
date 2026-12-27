/**
 * Mech Configuration System - Helpers
 *
 * Shared constants, location arrays, and utility functions used by
 * configuration definitions and consumers.
 */

import {
  BIPED_LOCATIONS,
  getLocationsForConfiguration,
  QUAD_LOCATIONS,
  TRIPOD_LOCATIONS,
} from '@/utils/mech/mechLocationRegistry';

import { MechLocation, MechConfiguration } from './MechConfigTypes';

export {
  BIPED_LOCATIONS,
  QUAD_LOCATIONS,
  TRIPOD_LOCATIONS,
  getLocationsForConfiguration as getLocationsForConfig,
};

export function isValidLocationForConfig(
  location: MechLocation,
  config: MechConfiguration,
): boolean {
  const validLocations = getLocationsForConfiguration(config);
  return validLocations.includes(location);
}

/**
 * Canonical location abbreviations for all mech locations
 *
 * Includes all configurations: biped, quad, tripod, and LAM fighter mode.
 * Use this as the single source of truth for location abbreviations.
 */
export const LOCATION_ABBREVIATION_MAP: Readonly<Record<MechLocation, string>> =
  {
    [MechLocation.HEAD]: 'HD',
    [MechLocation.CENTER_TORSO]: 'CT',
    [MechLocation.LEFT_TORSO]: 'LT',
    [MechLocation.RIGHT_TORSO]: 'RT',
    [MechLocation.LEFT_ARM]: 'LA',
    [MechLocation.RIGHT_ARM]: 'RA',
    [MechLocation.LEFT_LEG]: 'LL',
    [MechLocation.RIGHT_LEG]: 'RL',
    [MechLocation.CENTER_LEG]: 'CL',
    [MechLocation.FRONT_LEFT_LEG]: 'FLL',
    [MechLocation.FRONT_RIGHT_LEG]: 'FRL',
    [MechLocation.REAR_LEFT_LEG]: 'RLL',
    [MechLocation.REAR_RIGHT_LEG]: 'RRL',
    [MechLocation.NOSE]: 'NOS',
    [MechLocation.LEFT_WING]: 'LW',
    [MechLocation.RIGHT_WING]: 'RW',
    [MechLocation.AFT]: 'AFT',
    [MechLocation.FUSELAGE]: 'FUS',
  };

export function getLocationAbbreviation(location: MechLocation): string {
  return LOCATION_ABBREVIATION_MAP[location] || location;
}

export function isLegLocation(location: MechLocation): boolean {
  return [
    MechLocation.LEFT_LEG,
    MechLocation.RIGHT_LEG,
    MechLocation.CENTER_LEG,
    MechLocation.FRONT_LEFT_LEG,
    MechLocation.FRONT_RIGHT_LEG,
    MechLocation.REAR_LEFT_LEG,
    MechLocation.REAR_RIGHT_LEG,
  ].includes(location);
}

export function isArmLocation(location: MechLocation): boolean {
  return [MechLocation.LEFT_ARM, MechLocation.RIGHT_ARM].includes(location);
}

export function hasRearArmor(location: MechLocation): boolean {
  return [
    MechLocation.CENTER_TORSO,
    MechLocation.LEFT_TORSO,
    MechLocation.RIGHT_TORSO,
  ].includes(location);
}

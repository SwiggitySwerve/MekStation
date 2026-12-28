import type { ILAMModeDefinition } from './MechConfigTypes';

import { MechConfiguration, MechLocation } from './MechConfigTypes';

/** Native subtype shared by construction and BV; retain legacy exact matching. */
export function isBimodalLAM(type?: string): boolean {
  return type?.toLowerCase() === 'bimodal';
}

/**
 * MegaMek 48fcb2f64 TestMek.java:191-200: conversion equipment uses 10%
 * (standard) or 15% (bimodal) of tonnage, rounded up to whole tons.
 * The caller selects LAMs; ordinary mech construction does not pay this mass.
 */
function getLAMConversionWeight(tonnage: number, type?: string): number {
  return Math.ceil(tonnage * (isBimodalLAM(type) ? 0.15 : 0.1));
}

/** TestMek.java:191-200 (48fcb2f64). QuadVee tracks and wheels are separate. */
export function getMechConversionWeight(
  tonnage: number,
  configuration?: MechConfiguration,
  lamType?: string,
): number {
  if (configuration === MechConfiguration.LAM)
    return getLAMConversionWeight(tonnage, lamType);
  if (configuration === MechConfiguration.QUADVEE)
    return getLAMConversionWeight(tonnage);
  return 0;
}

/** Where each location's armor goes when a LAM is in fighter mode. */
export const LAM_FIGHTER_ARMOR_MAPPING: NonNullable<
  ILAMModeDefinition['armorLocationMapping']
> = {
  [MechLocation.HEAD]: MechLocation.NOSE,
  [MechLocation.CENTER_TORSO]: MechLocation.FUSELAGE,
  [MechLocation.LEFT_TORSO]: MechLocation.LEFT_WING,
  [MechLocation.RIGHT_TORSO]: MechLocation.RIGHT_WING,
  [MechLocation.LEFT_ARM]: MechLocation.LEFT_WING,
  [MechLocation.RIGHT_ARM]: MechLocation.RIGHT_WING,
  [MechLocation.LEFT_LEG]: MechLocation.AFT,
  [MechLocation.RIGHT_LEG]: MechLocation.AFT,
  [MechLocation.NOSE]: MechLocation.NOSE,
  [MechLocation.LEFT_WING]: MechLocation.LEFT_WING,
  [MechLocation.RIGHT_WING]: MechLocation.RIGHT_WING,
  [MechLocation.AFT]: MechLocation.AFT,
  [MechLocation.FUSELAGE]: MechLocation.FUSELAGE,
  // Non-LAM locations (required by type)
  [MechLocation.CENTER_LEG]: MechLocation.AFT,
  [MechLocation.FRONT_LEFT_LEG]: MechLocation.AFT,
  [MechLocation.FRONT_RIGHT_LEG]: MechLocation.AFT,
  [MechLocation.REAR_LEFT_LEG]: MechLocation.AFT,
  [MechLocation.REAR_RIGHT_LEG]: MechLocation.AFT,
};

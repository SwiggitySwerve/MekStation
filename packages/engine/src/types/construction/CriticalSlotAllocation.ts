/**
 * Critical Slot Allocation Types
 *
 * Defines mech locations and their critical slot counts.
 */

/**
 * Mech locations for critical slot allocation
 *
 * Includes all locations across all mech configurations:
 * - Biped: HEAD, CT, LT, RT, LA, RA, LL, RL (8 locations)
 * - Quad: HEAD, CT, LT, RT, FLL, FRL, RLL, RRL (8 locations)
 * - Tripod: HEAD, CT, LT, RT, LA, RA, LL, RL, CL (9 locations)
 * - LAM Mech: Same as Biped
 * - LAM Fighter: NOSE, LW, RW, AFT, FUSELAGE (5 locations, for armor mapping)
 */
export enum MechLocation {
  // Universal locations (all configurations)
  HEAD = 'Head',
  CENTER_TORSO = 'Center Torso',
  LEFT_TORSO = 'Left Torso',
  RIGHT_TORSO = 'Right Torso',

  // Biped/Tripod/LAM arm locations
  LEFT_ARM = 'Left Arm',
  RIGHT_ARM = 'Right Arm',

  // Biped/Tripod/LAM leg locations
  LEFT_LEG = 'Left Leg',
  RIGHT_LEG = 'Right Leg',

  // Tripod-specific location
  CENTER_LEG = 'Center Leg',

  // Quad/QuadVee-specific locations
  FRONT_LEFT_LEG = 'Front Left Leg',
  FRONT_RIGHT_LEG = 'Front Right Leg',
  REAR_LEFT_LEG = 'Rear Left Leg',
  REAR_RIGHT_LEG = 'Rear Right Leg',

  // LAM Fighter mode locations (for armor mapping)
  NOSE = 'Nose',
  LEFT_WING = 'Left Wing',
  RIGHT_WING = 'Right Wing',
  AFT = 'Aft',
  FUSELAGE = 'Fuselage',
}

/**
 * Critical slot counts per location
 *
 * Note: All leg locations (biped, quad, tripod) have 6 slots.
 * LAM fighter locations are for armor mapping only, not critical slots.
 */
export const LOCATION_SLOT_COUNTS: Readonly<Record<MechLocation, number>> = {
  // Universal locations
  [MechLocation.HEAD]: 6,
  [MechLocation.CENTER_TORSO]: 12,
  [MechLocation.LEFT_TORSO]: 12,
  [MechLocation.RIGHT_TORSO]: 12,

  // Biped/Tripod/LAM arm locations
  [MechLocation.LEFT_ARM]: 12,
  [MechLocation.RIGHT_ARM]: 12,

  // Biped/Tripod/LAM leg locations (6 slots)
  [MechLocation.LEFT_LEG]: 6,
  [MechLocation.RIGHT_LEG]: 6,

  // Tripod center leg
  [MechLocation.CENTER_LEG]: 6,

  // Quad/QuadVee leg locations (6 slots each - same as biped legs)
  [MechLocation.FRONT_LEFT_LEG]: 6,
  [MechLocation.FRONT_RIGHT_LEG]: 6,
  [MechLocation.REAR_LEFT_LEG]: 6,
  [MechLocation.REAR_RIGHT_LEG]: 6,

  // LAM Fighter mode locations (not used for critical slots, 0 by convention)
  [MechLocation.NOSE]: 0,
  [MechLocation.LEFT_WING]: 0,
  [MechLocation.RIGHT_WING]: 0,
  [MechLocation.AFT]: 0,
  [MechLocation.FUSELAGE]: 0,
};

/**
 * Note on Superheavy Mechs:
 *
 * Superheavy mechs (105-200 tons) use the same entry count per location
 * as standard mechs (12 for torsos/arms, 6 for head/legs). The difference
 * is that each entry is a "double-slot" that can hold two single-crit items.
 * Equipment slot consumption is calculated via ceil(N/2) for crit entries.
 *
 * @see getLocationSlotCount in MechConfigurationSystem.ts for config-based lookup
 */

import type { VehicleHitLocation } from './VehicleCombatInterfaces';

/**
 * Standard biped/quad combat location strings (including rear torso keys).
 */
export type BipedCombatLocation =
  | 'head'
  | 'center_torso'
  | 'center_torso_rear'
  | 'left_torso'
  | 'left_torso_rear'
  | 'right_torso'
  | 'right_torso_rear'
  | 'left_arm'
  | 'right_arm'
  | 'left_leg'
  | 'right_leg';

/**
 * Combat-specific location strings that map to MechLocation enum values.
 * Includes Tripod `'center_leg'` (MegaMek 48fcb2f64 `TripodMek.java:63-66`, `Mek.java:170`).
 */
export type CombatLocation = BipedCombatLocation | 'center_leg';

/** Where a player may call a shot (MegaMek `CalledShot.java:54-59`). */
export const CALLED_SHOTS_DIRECTIONS = [
  'high',
  'low',
  'left',
  'right',
] as const;
export type CalledShot = (typeof CALLED_SHOTS_DIRECTIONS)[number];

/** What a player may aim at on a 'Mech, in the order a player reads them. */
export const MEK_AIMED_LOCATIONS = [
  'head',
  'center_torso',
  'left_torso',
  'right_torso',
  'left_arm',
  'right_arm',
  'left_leg',
  'right_leg',
  'center_leg',
] as const;
export type MekAimedLocation = (typeof MEK_AIMED_LOCATIONS)[number];

/** What a player may aim at on a vehicle or VTOL, in the same order. */
export const VEHICLE_AIMED_LOCATIONS = [
  'front',
  'front_left',
  'front_right',
  'left_side',
  'right_side',
  'rear_left',
  'rear_right',
  'rear',
  'turret',
  'turret_2',
  'rotor',
] as const satisfies readonly VehicleHitLocation[];

export const AIMED_LOCATIONS = [
  ...MEK_AIMED_LOCATIONS,
  ...VEHICLE_AIMED_LOCATIONS,
] as const;
export type AimedLocation = (typeof AIMED_LOCATIONS)[number];

export function isMekAimedLocation(
  location: AimedLocation,
): location is MekAimedLocation {
  return (MEK_AIMED_LOCATIONS as readonly string[]).includes(location);
}

/**
 * Per-location numeric values (armor or internal structure) for a BattleMech.
 * Standard locations are required; Tripod `'center_leg'` is optional so bipeds
 * and quads do not carry a phantom center leg.
 */
export type CombatLocationValues = Record<BipedCombatLocation, number> &
  Partial<Record<'center_leg', number>>;

import type { CombatLocation } from './CombatLocationTypes';

import { MechLocation } from '../construction/CriticalSlotAllocation';

// =============================================================================
// Type Guards and Location Helpers
// =============================================================================

const FRONT_COMBAT_LOCATION_BY_REAR = {
  center_torso_rear: 'center_torso',
  left_torso_rear: 'left_torso',
  right_torso_rear: 'right_torso',
} as const satisfies Partial<Record<CombatLocation, CombatLocation>>;

const rearByFront = new Map<string, string>(
  Object.entries(FRONT_COMBAT_LOCATION_BY_REAR).map(([rear, front]) => [
    front,
    rear,
  ]),
);

const TRANSFER_LOCATION_BY_DESTROYED_LOCATION: Readonly<
  Partial<Record<MechLocation, MechLocation>>
> = {
  [MechLocation.LEFT_ARM]: MechLocation.LEFT_TORSO,
  [MechLocation.RIGHT_ARM]: MechLocation.RIGHT_TORSO,
  [MechLocation.LEFT_LEG]: MechLocation.LEFT_TORSO,
  [MechLocation.RIGHT_LEG]: MechLocation.RIGHT_TORSO,
  [MechLocation.CENTER_LEG]: MechLocation.CENTER_TORSO,
  [MechLocation.LEFT_TORSO]: MechLocation.CENTER_TORSO,
  [MechLocation.RIGHT_TORSO]: MechLocation.CENTER_TORSO,
};

const TRANSFER_COMBAT_LOCATION_BY_DESTROYED_LOCATION: Readonly<
  Partial<Record<CombatLocation, CombatLocation>>
> = {
  left_arm: 'left_torso',
  right_arm: 'right_torso',
  left_leg: 'left_torso',
  right_leg: 'right_torso',
  center_leg: 'center_torso',
  left_torso: 'center_torso',
  // MegaMek 48fcb2f64, Mek.java:3153-3175 keeps the rear flag on transfer.
  left_torso_rear: 'center_torso_rear',
  right_torso: 'center_torso',
  right_torso_rear: 'center_torso_rear',
};

/**
 * Check if a combat location is a rear location.
 */
export function isRearCombatLocation(
  location: string,
): location is keyof typeof FRONT_COMBAT_LOCATION_BY_REAR {
  return Object.hasOwn(FRONT_COMBAT_LOCATION_BY_REAR, location);
}

/** Separate armor arcs share one internal structure in the damage fold. */
export function torsoStructureMirror(location: string): string | undefined {
  return isRearCombatLocation(location)
    ? getFrontCombatLocation(location)
    : rearByFront.get(location);
}

export function sumLocationValues(
  values: Readonly<Record<string, number>>,
): number {
  return Object.values(values).reduce((total, value) => total + value, 0);
}

/**
 * The damage reducer mirrors torso structure across both armor arcs. A
 * construction with only a front structure entry has one repairable pool.
 * Preserve every other value for the ordinary construction checks, including
 * conflicting mirrors. The recorded battle and its armor arcs stay intact.
 * @spec openspec/specs/campaign-unit-combat-state/spec.md
 */
export function structureForConstruction(
  structure: Readonly<Record<string, number>>,
  maximum?: Readonly<Record<string, number>>,
): Readonly<Record<string, number>> {
  if (!maximum) return structure;
  let projected: Record<string, number> | undefined;
  for (const key of Object.keys(structure)) {
    if (!isRearCombatLocation(key) || Object.hasOwn(maximum, key)) continue;
    const front = getFrontCombatLocation(key);
    if (
      !Object.hasOwn(maximum, front) ||
      !Object.hasOwn(structure, front) ||
      structure[front] !== structure[key]
    )
      continue;
    projected ??= { ...structure };
    delete projected[key];
  }
  return projected ?? structure;
}

/**
 * Check if a location is a limb.
 */
export function isLimbLocation(location: MechLocation): boolean {
  return (
    location === MechLocation.LEFT_ARM ||
    location === MechLocation.RIGHT_ARM ||
    location === MechLocation.LEFT_LEG ||
    location === MechLocation.RIGHT_LEG ||
    location === MechLocation.CENTER_LEG
  );
}

/**
 * Check if a location is a torso.
 */
export function isTorsoLocation(location: MechLocation): boolean {
  return (
    location === MechLocation.CENTER_TORSO ||
    location === MechLocation.LEFT_TORSO ||
    location === MechLocation.RIGHT_TORSO
  );
}

/**
 * Get the front version of a rear combat location.
 */
export function getFrontCombatLocation(
  location: CombatLocation,
): CombatLocation {
  return isRearCombatLocation(location)
    ? FRONT_COMBAT_LOCATION_BY_REAR[location]
    : location;
}

/**
 * Get the damage transfer location for a destroyed limb.
 */
export function getTransferLocation(
  location: MechLocation,
): MechLocation | null {
  return TRANSFER_LOCATION_BY_DESTROYED_LOCATION[location] ?? null;
}

/**
 * Get the transfer combat location for a destroyed limb.
 */
export function getTransferCombatLocation(
  location: CombatLocation,
): CombatLocation | null {
  return TRANSFER_COMBAT_LOCATION_BY_DESTROYED_LOCATION[location] ?? null;
}

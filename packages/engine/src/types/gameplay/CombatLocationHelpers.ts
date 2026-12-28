import type { CombatLocation } from './CombatLocationTypes';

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
 * Get the transfer combat location for a destroyed limb.
 */
export function getTransferCombatLocation(
  location: CombatLocation,
): CombatLocation | null {
  return TRANSFER_COMBAT_LOCATION_BY_DESTROYED_LOCATION[location] ?? null;
}

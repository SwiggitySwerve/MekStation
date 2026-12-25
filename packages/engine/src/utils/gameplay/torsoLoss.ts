/**
 * What a 'Mech loses with a torso. Both armor arcs stand on one structure, so
 * losing it from either side takes the armor of both (MegaMek 48fcb2f64a1b
 * Entity.java:13881-13886), and a side torso takes its arm (13945-13948).
 * A later hit on either arc then goes on to the center torso and keeps its
 * side (Mek.java:3153-3160).
 *
 * Battles recorded before this kept the armor of the other arc. Only a battle
 * whose opening carries `wholeTorsoLoss` loses both.
 */
import type {
  IGameCreatedPayload,
  IGameState,
  IUnitGameState,
} from '@/types/gameplay';

import {
  isRearCombatLocation,
  torsoStructureMirror,
} from '@/types/gameplay/CombatLocationHelpers';

/** What the opening of every new battle records about torsos. */
export const TORSO_LOSS_OPENING = { wholeTorsoLoss: true } as const;

export function seedTorsoLoss({
  wholeTorsoLoss,
}: Pick<IGameCreatedPayload, 'wholeTorsoLoss'>): Pick<
  IGameState,
  'wholeTorsoLoss'
> {
  return wholeTorsoLoss ? TORSO_LOSS_OPENING : {};
}

/** The arm that goes with this side torso when it is destroyed. */
export function getArmForSideTorso(
  location: string,
): 'left_arm' | 'right_arm' | null {
  if (location === 'left_torso' || location === 'left_torso_rear') {
    return 'left_arm';
  }
  if (location === 'right_torso' || location === 'right_torso_rear') {
    return 'right_arm';
  }
  return null;
}

/** The unit's locations after it lost this one. */
export function withLocationLost(
  held: Pick<IUnitGameState, 'armor' | 'structure' | 'destroyedLocations'>,
  location: string,
  wholeTorsoLoss: true | undefined,
): Pick<IUnitGameState, 'armor' | 'structure' | 'destroyedLocations'> {
  if (held.destroyedLocations.includes(location)) return held;
  const otherArc = wholeTorsoLoss && torsoStructureMirror(location);
  const arm = getArmForSideTorso(location);
  const alsoLost = [otherArc, arm].filter(
    (part): part is string => !!part && !held.destroyedLocations.includes(part),
  );
  const emptied = Object.fromEntries(
    (otherArc ? [location, ...alsoLost] : alsoLost).map((part) => [part, 0]),
  );
  return {
    armor: { ...held.armor, ...emptied },
    structure: { ...held.structure, ...emptied },
    destroyedLocations: [...held.destroyedLocations, location, ...alsoLost],
  };
}

/** The lost locations with each torso named once, for lists and counts. */
export function lostLocationsByName(
  destroyedLocations: readonly string[],
): readonly string[] {
  return destroyedLocations.filter(
    (lost) =>
      !isRearCombatLocation(lost) ||
      !destroyedLocations.includes(torsoStructureMirror(lost)!),
  );
}

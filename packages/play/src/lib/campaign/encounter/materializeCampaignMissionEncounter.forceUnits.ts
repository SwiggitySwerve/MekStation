import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { type MissionArrivals, NO_ARRIVALS } from './missionArrivals';

export interface AssignedForceUnit {
  readonly unitRef: string;
  readonly pilotRef?: string;
  /** The campaign roster unit this is (T1); absent for OpFor units. */
  readonly rosterUnitId?: string;
  /** The turn it arrives; absent, it starts on the map. */
  readonly arrivesOnTurn?: number;
  /** The place in the force of the vehicle it starts in. */
  readonly ridesIn?: number;
}

export function rosterUnitsToForceUnits(
  rosterUnits: readonly IRosterUnitProjection[],
  arrivals: MissionArrivals = NO_ARRIVALS,
): readonly AssignedForceUnit[] {
  return rosterUnits.map((unit) => {
    if (!unit.unitRef) {
      throw new Error(
        `Roster unit ${unit.unitName} has no canonical unitRef; cannot launch.`,
      );
    }
    const late = arrivals.get(unit.unitId);
    return {
      unitRef: unit.unitRef,
      pilotRef: unit.pilotId,
      rosterUnitId: unit.unitId,
      ...(late && { arrivesOnTurn: late.turn }),
    };
  });
}

export function stableStringHash(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * How many copies of a design the player chose as the opponent answer their
 * units one for one. A platoon or a squad is worth a fraction of a 'Mech, so it
 * brings none of its own, and a force of nothing else meets one. A drawn enemy
 * is sized by Battle Value instead (`selectBattleOpponents`).
 */
export function opponentCount(
  playerUnits: readonly { readonly unitRef: string }[],
): number {
  const small = playerUnits.filter(({ unitRef }) =>
    /^(?:infantry|battlearmor):/.test(unitRef),
  );
  return Math.max(1, playerUnits.length - small.length);
}

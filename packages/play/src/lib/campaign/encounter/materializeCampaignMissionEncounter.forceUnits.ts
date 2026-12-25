import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

export interface AssignedForceUnit {
  readonly unitRef: string;
  readonly pilotRef?: string;
  /** The campaign roster unit this is (T1); absent for OpFor units. */
  readonly rosterUnitId?: string;
}

export function rosterUnitsToForceUnits(
  rosterUnits: readonly IRosterUnitProjection[],
): readonly AssignedForceUnit[] {
  return rosterUnits.map((unit) => {
    if (!unit.unitRef) {
      throw new Error(
        `Roster unit ${unit.unitName} has no canonical unitRef; cannot launch.`,
      );
    }
    return {
      unitRef: unit.unitRef,
      pilotRef: unit.pilotId,
      rosterUnitId: unit.unitId,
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

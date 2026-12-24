import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { WIZARD_REPRESENTATIVE_UNITS } from '@/lib/campaign/wizard/representativeUnits';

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

export function selectOpponentUnits({
  count,
  seed,
}: {
  readonly count: number;
  readonly seed: string;
}): readonly AssignedForceUnit[] {
  const representativeUnitCount = WIZARD_REPRESENTATIVE_UNITS.length;
  if (representativeUnitCount === 0) {
    throw new Error('No representative units are available for OpFor creation');
  }

  const offset = stableStringHash(seed) % representativeUnitCount;
  return Array.from({ length: count }, (_, index) => {
    const representativeUnit =
      WIZARD_REPRESENTATIVE_UNITS[(offset + index) % representativeUnitCount];
    if (!representativeUnit) {
      throw new Error('Representative OpFor unit selection failed');
    }
    return { unitRef: representativeUnit.unitRef };
  });
}

/**
 * How many stock 'Mechs answer the player's units one for one. A platoon or a
 * squad is worth a fraction of any of them, so it brings none of its own, and a
 * force of nothing else meets one.
 */
export function opponentCount(
  playerUnits: readonly { readonly unitRef: string }[],
): number {
  const small = playerUnits.filter(({ unitRef }) =>
    /^(?:infantry|battlearmor):/.test(unitRef),
  );
  return Math.max(1, playerUnits.length - small.length);
}

/**
 * As many stock designs as the player fields, or down to `fewest`, with a total
 * Battle Value as close to theirs as the designs allow. A design may appear
 * more than once.
 */
export function selectClosestOpponentUnits({
  battleValueOf,
  count,
  fewest = count,
  playerBV,
}: {
  readonly battleValueOf: (unitRef: string) => number;
  readonly count: number;
  readonly fewest?: number;
  readonly playerBV: number;
}): readonly AssignedForceUnit[] {
  const designs = WIZARD_REPRESENTATIVE_UNITS.map(({ unitRef }) => ({
    unitRef,
    bv: battleValueOf(unitRef),
  }));
  let best: { readonly miss: number; readonly refs: readonly string[] } = {
    miss: Infinity,
    refs: [],
  };
  // Each choice starts at the last design taken, so no mix is tried twice.
  const extend = (from: number, refs: readonly string[], left: number) => {
    if (refs.length >= fewest && Math.abs(left) < best.miss)
      best = { miss: Math.abs(left), refs };
    if (refs.length === count) return;
    designs.slice(from).forEach(({ unitRef, bv }, step) => {
      extend(from + step, [...refs, unitRef], left - bv);
    });
  };
  extend(0, [], playerBV);
  return best.refs.map((unitRef) => ({ unitRef }));
}

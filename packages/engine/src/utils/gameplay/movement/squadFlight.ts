/**
 * A squad or platoon that flies may land. It keeps its `vtol` mode on the
 * ground, so every hex still costs 1 MP (MegaMek 48fcb2f64,
 * MoveStep.java:3376-3379), but it has only its ground MP there.
 */
import type { IMovementCapability, IUnitGameState } from '@/types/gameplay';

import { pendingAltitudeControlMovementCost } from './altitudeControlAccounting';

/**
 * 0 landed, 1 flying; undefined for a unit that cannot land. A new battle
 * records it at the start, and only a unit that may land records one. Without
 * a record, a caller that gives the capability of a unit that may land is told
 * it flies; one that gives none is told nothing, so shots, melee and stacking
 * in an older battle stay as they were.
 */
export function squadAltitude(
  unit: Pick<IUnitGameState, 'combatState'>,
  capability?: IMovementCapability | null,
): number | undefined {
  const combat = unit.combatState;
  if (combat?.kind !== 'squad' && combat?.kind !== 'platoon') return undefined;
  return (
    combat.state.altitude ??
    (capability?.landedMP === undefined ? undefined : 1)
  );
}

/**
 * The capability of a landed squad: its ground MP, and no jump
 * (MoveStep.java:2419-2423). Infantry may always walk one hex (2481-2494,
 * 2580), so it keeps 1 MP beyond what changing altitude cost this turn.
 * Applying it twice gives the same figures.
 */
export function withSquadLanding(
  unit: IUnitGameState,
  capability: IMovementCapability,
): IMovementCapability {
  if (squadAltitude(unit, capability) !== 0) return capability;
  const walkMP = Math.max(
    capability.landedMP ?? 0,
    pendingAltitudeControlMovementCost(unit).mpCost + 1,
  );
  return {
    ...capability,
    walkMP,
    runMP: walkMP + capability.runMP - capability.walkMP,
    jumpMP: 0,
    landed: true,
  };
}

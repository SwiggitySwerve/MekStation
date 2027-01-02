/**
 * The "Force enemy retreat" victory condition: a side loses once every one of
 * its units is off the field or withdrawing. Every side is judged alike, at
 * the moments elimination is judged. The condition turns forced withdrawal on
 * (`morale/forcedWithdrawal.ts`), so a crippled unit or a broken side counts.
 */
import type { IGameState } from '@/types/gameplay';
import type { IObjectiveOutcome } from '@/types/scenario/ScenarioInterfaces';

import { getUnitOperability } from '../unitOperability';
import { lastSideHolding } from './crippleVictory';

/**
 * Null while undecided, and once elimination decides instead. Whoever rides goes
 * where its carrier goes, so the units on the board answer for it. One in a
 * tunnel answers for itself.
 */
export function evaluateRetreatVictory(
  state: IGameState,
): IObjectiveOutcome | null {
  if (!state.retreatVictory) return null;
  const winningSide = lastSideHolding(state, (side) =>
    [
      ...Object.values(state.units),
      ...Object.values(state.below ?? {}).map(({ unit }) => unit),
    ].every(
      (unit) =>
        unit.side !== side ||
        !getUnitOperability(unit).onField ||
        unit.isWithdrawing ||
        unit.isRetreating,
    ),
  );
  if (winningSide === null) return null;
  return {
    decided: true,
    winningSide,
    reason: 'objective',
    objectiveType: 'retreat',
  };
}

/**
 * The "Force enemy retreat" victory condition: a side loses once every one of
 * its units is off the field or withdrawing. Every side is judged alike, at
 * the moments elimination is judged. The condition turns forced withdrawal on
 * (`morale/forcedWithdrawal.ts`), so a crippled unit or a broken side counts.
 */
import type { IGameConfig, IGameState } from '@/types/gameplay';
import type { IObjectiveOutcome } from '@/types/scenario/ScenarioInterfaces';

import { getUnitOperability } from '../unitOperability';
import { lastSideHolding } from './crippleVictory';

/**
 * How a battle opening records the condition, in `config.victoryConditions`.
 * Battles recorded before it worked carry `retreat`, which decides nothing;
 * they must keep their result when replayed.
 */
export const RETREAT_VICTORY_TOKEN = 'force_retreat';

export function isRetreatVictory(
  conditions: IGameConfig['victoryConditions'] | undefined,
): boolean {
  return conditions?.includes(RETREAT_VICTORY_TOKEN) ?? false;
}

/** What the opening adds to the battle's first state. */
export function seedRetreatVictory(
  conditions: IGameConfig['victoryConditions'] | undefined,
): Pick<IGameState, 'retreatVictory'> {
  return isRetreatVictory(conditions) ? { retreatVictory: true } : {};
}

/** Null while undecided, and once elimination decides instead. */
export function evaluateRetreatVictory(
  state: IGameState,
): IObjectiveOutcome | null {
  if (!state.retreatVictory) return null;
  const winningSide = lastSideHolding(state, (side) =>
    Object.values(state.units).every(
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

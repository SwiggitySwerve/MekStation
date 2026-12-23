/**
 * The "Force enemy retreat" victory condition: a side loses once every one of
 * its units is off the field or withdrawing. Both sides are judged alike, at
 * the moments elimination is judged. The condition turns forced withdrawal on
 * (`morale/forcedWithdrawal.ts`), so a crippled unit or a broken side counts.
 */
import type { IGameConfig, IGameState } from '@/types/gameplay';
import type { IObjectiveOutcome } from '@/types/scenario/ScenarioInterfaces';

import { GameSide } from '@/types/gameplay';

import { getUnitOperability } from '../unitOperability';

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

/** Null while undecided, and once a side has no unit left: that is elimination. */
export function evaluateRetreatVictory(
  state: IGameState,
): IObjectiveOutcome | null {
  if (!state.retreatVictory) return null;
  const standing = (side: GameSide) =>
    Object.values(state.units).filter(
      (unit) => unit.side === side && getUnitOperability(unit).onField,
    );
  const player = standing(GameSide.Player);
  const opponent = standing(GameSide.Opponent);
  if (player.length === 0 || opponent.length === 0) return null;

  const driven = (units: typeof player) =>
    units.every((unit) => unit.isWithdrawing || unit.isRetreating);
  const playerDriven = driven(player);
  const opponentDriven = driven(opponent);
  if (!playerDriven && !opponentDriven) return null;
  return {
    decided: true,
    winningSide:
      playerDriven && opponentDriven
        ? 'draw'
        : opponentDriven
          ? GameSide.Player
          : GameSide.Opponent,
    reason: 'objective',
    objectiveType: 'retreat',
  };
}

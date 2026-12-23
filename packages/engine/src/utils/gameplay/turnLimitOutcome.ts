import {
  GamePhase,
  type IGameState,
} from '@/types/gameplay/GameSessionInterfaces';

/**
 * In alternating play, every unit can act during the last numbered round.
 * Earlier recordings retain each original consumer's boundary.
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 */
export function hasReachedTurnLimit(
  state: Pick<IGameState, 'turn' | 'phase' | 'sequencedTurns'>,
  turnLimit: number,
  legacyBoundary: 'enter' | 'after' = 'enter',
): boolean {
  if (!(turnLimit > 0) || state.turn < turnLimit) return false;
  if (state.turn > turnLimit) return true;
  return state.sequencedTurns
    ? state.phase === GamePhase.End
    : legacyBoundary === 'enter';
}

/**
 * Single owner of the turn-limit outcome: the result when a battle reaches
 * its turn limit with units still standing on both sides and no scenario
 * objective has decided it.
 *
 * MegaMek 48fcb2f64 resolves an expired game by victory points when the
 * scenario scores them, and otherwise ends it in a draw
 * (megamek/src/megamek/server/victory/VictoryHelper.java:122-127 and
 * :243-246; VictoryPointVictory.java:180-199 draws tied or scoreless VP).
 * MekStation battles keep no victory point tally
 * (`IVictoryConditionDef.victoryPoints` is never read), so the result is a
 * draw. Victory point resolution belongs here when that tally exists.
 *
 * Damage dealt and surviving-unit counts do not decide the result.
 */
export function resolveTurnLimitWinner(): 'draw' {
  return 'draw';
}

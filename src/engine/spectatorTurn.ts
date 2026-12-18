import { GamePhase, GameSide } from '@/types/gameplay';
import { opposingSide } from '@/utils/gameplay/morale/moraleShift';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import type { InteractiveSession } from './InteractiveSession';

function advanceIfPhase(session: InteractiveSession, phase: GamePhase): void {
  if (session.getState().phase === phase) {
    session.advancePhase();
  }
}

function runAiPhase(session: InteractiveSession, phase: GamePhase): void {
  if (session.getState().phase !== phase) return;
  session.runAITurn(GameSide.Player);
  session.runAITurn(GameSide.Opponent);
  session.advancePhase();
}

/**
 * Plays one full AI-vs-AI turn of a spectator session: advance Initiative;
 * in Movement, WeaponAttack and PhysicalAttack run the Player then the
 * Opponent AI and advance; advance Heat; advance End. `continued` is false
 * when the game is over, before or after the turn.
 */
export function runSpectatorTurn(session: InteractiveSession): {
  continued: boolean;
} {
  if (session.isGameOver()) return { continued: false };

  if (session.getState().sequencedTurns) {
    const turn = session.getState().turn;
    while (!session.isGameOver() && session.getState().turn === turn) {
      const before = session.getSession();
      const winner = pendingInitiativeWinner(before);
      const active = session.getActiveUnitId();
      if (active)
        session.runAITurn(before.currentState.units[active].side, active);
      else session.advancePhase(winner ? opposingSide(winner) : undefined);
      if (session.getSession().events.length === before.events.length)
        throw new Error('Spectator turn stalled');
    }
    return { continued: !session.isGameOver() };
  }
  advanceIfPhase(session, GamePhase.Initiative);
  runAiPhase(session, GamePhase.Movement);
  runAiPhase(session, GamePhase.WeaponAttack);
  runAiPhase(session, GamePhase.PhysicalAttack);
  advanceIfPhase(session, GamePhase.Heat);
  advanceIfPhase(session, GamePhase.End);

  return { continued: !session.isGameOver() };
}

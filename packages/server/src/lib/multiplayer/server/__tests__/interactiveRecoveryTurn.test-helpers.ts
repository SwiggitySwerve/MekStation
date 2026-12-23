/**
 * The next turn step of a recovery fixture: the initiative winner's order
 * choice, the active unit's pass, or a plain phase advance. A six-phase
 * session only ever takes the plain advance.
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 */
import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type {
  IAdvancePhaseIntent,
  IPassIntent,
} from '@/types/multiplayer/Protocol';

import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

export interface IRecoveryTurnStep {
  /** The side whose controller must send the step; null when any seat may. */
  readonly side: GameSide | null;
  readonly intent: IAdvancePhaseIntent | IPassIntent;
}

/** The winner chooses `firstMover`; otherwise the active unit passes. */
export function nextRecoveryTurnStep(
  session: IGameSession,
  firstMover: GameSide = GameSide.Player,
): IRecoveryTurnStep {
  const winner = pendingInitiativeWinner(session);
  if (winner)
    return { side: winner, intent: { kind: 'AdvancePhase', firstMover } };
  const unitId = session.currentState.sequencedTurns
    ? getActivePhaseUnitId(session)
    : null;
  if (unitId)
    return {
      side: session.currentState.units[unitId].side,
      intent: { kind: 'Pass', unitId },
    };
  return { side: null, intent: { kind: 'AdvancePhase' } };
}

/** Apply the next step directly to an in-process session. */
export function stepRecoveryTurn(
  session: InteractiveSession,
  firstMover: GameSide = GameSide.Player,
): void {
  const { intent } = nextRecoveryTurnStep(session.getSession(), firstMover);
  if (intent.kind === 'Pass') session.passActivation(intent.unitId);
  else session.advancePhase(intent.firstMover);
}

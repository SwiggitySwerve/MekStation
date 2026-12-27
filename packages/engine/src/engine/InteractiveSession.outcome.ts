import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { IBattleLaunchLinkage } from '@/types/gameplay/GameplaySessionPort';

import {
  calculateGameOutcome,
  gameOutcomeReasonToGameEndedReason,
  gameOutcomeWinnerToGameEndedWinner,
} from '@/lib/battle-session/GameOutcomeCalculator';
import { deriveCombatOutcome } from '@/lib/battle-session/outcome/combatOutcome';
import {
  GameStatus,
  type IGameConfig,
  type IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import { endGame } from '@/utils/gameplay/gameSession';

interface IFinalizeSessionOutcomeInput {
  readonly session: IGameSession;
  readonly gameConfig: IGameConfig;
  readonly startedAt: string;
  readonly linkage: IBattleLaunchLinkage;
}

interface IFinalizeSessionOutcomeResult {
  readonly session: IGameSession;
  readonly outcome: ICombatOutcome | null;
}

export function finalizeSessionOutcome(
  input: IFinalizeSessionOutcomeInput,
): IFinalizeSessionOutcomeResult {
  let session = input.session;

  if (session.currentState.status === GameStatus.Active) {
    const result = calculateGameOutcome({
      state: session.currentState,
      events: session.events,
      config: input.gameConfig,
      startedAt: input.startedAt,
      endedAt: new Date().toISOString(),
    });
    session = endGame(
      session,
      gameOutcomeWinnerToGameEndedWinner(result.winner),
      gameOutcomeReasonToGameEndedReason(result.reason),
    );
  }

  if (session.currentState.status !== GameStatus.Completed) {
    return { session, outcome: null };
  }

  let outcome: ICombatOutcome;
  try {
    outcome = deriveCombatOutcome(session, {
      contractId: input.linkage.contractId ?? undefined,
      scenarioId: input.linkage.scenarioId ?? undefined,
    });
  } catch {
    return { session, outcome: null };
  }

  return { session, outcome };
}

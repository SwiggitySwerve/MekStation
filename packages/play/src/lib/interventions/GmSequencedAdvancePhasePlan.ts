import { GamePhase, GameStatus, type IGameSession } from '@/types/gameplay';
import { nextPhase } from '@/utils/gameplay/gamePhaseTransitions';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { canAdvancePhase } from '@/utils/gameplay/gameSessionCore';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

/**
 * What a GM Advance Phase approval will make the engine do in a sequenced
 * battle. Approval calls `InteractiveSession.advancePhase()` without a
 * first-side choice, so the preview mirrors `advanceInteractiveSessionPhase`.
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 */
export type GmSequencedAdvancePhasePlan =
  | { readonly kind: 'advance'; readonly phase: GamePhase }
  | { readonly kind: 'roll-initiative' }
  | { readonly kind: 'blocked'; readonly reason: string };

export const GM_ROLL_INITIATIVE_PUBLIC_SUMMARY =
  'GM preview requested to roll initiative. The phase stays at Initiative until the winning side chooses who acts first.';

/** Returns undefined for legacy battles, whose previews keep the phase table. */
export function planGmSequencedAdvancePhase(
  session: IGameSession | undefined,
): GmSequencedAdvancePhasePlan | undefined {
  if (!session?.currentState.sequencedTurns) return undefined;
  const { phase, status, initiativeWinner } = session.currentState;

  if (status !== GameStatus.Active) {
    return {
      kind: 'blocked',
      reason: 'The game is not active, so the phase cannot advance.',
    };
  }
  if (phase === GamePhase.Initiative && !initiativeWinner) {
    return { kind: 'roll-initiative' };
  }
  const winner = pendingInitiativeWinner(session);
  if (winner) {
    return {
      kind: 'blocked',
      reason: `Initiative is waiting for the ${winner} side to choose who acts first. Advance Phase cannot make that choice.`,
    };
  }
  if (!canAdvancePhase(session)) {
    const unitId = getActivePhaseUnitId(session) ?? 'an eligible unit';
    const action = phase === GamePhase.Movement ? 'move' : 'declare';
    return {
      kind: 'blocked',
      reason: `Unit activations are pending: ${unitId} must ${action} or pass before the phase can advance.`,
    };
  }
  return { kind: 'advance', phase: nextPhase(phase, session) };
}

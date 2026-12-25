import { GamePhase, GameStatus, type IGameSession } from '@/types/gameplay';
import { nextPhase } from '@/utils/gameplay/gamePhaseTransitions';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { canAdvancePhase } from '@/utils/gameplay/gameSessionCore';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

/**
 * What a GM Advance Phase approval will make the engine do in a sequenced
 * battle. Approval calls `InteractiveSession.advancePhase()` without a
 * first-side choice, so the preview mirrors `advanceInteractiveSessionPhase`.
 */
export type GmSequencedAdvancePhasePlan =
  | { readonly kind: 'advance'; readonly phase: GamePhase }
  | { readonly kind: 'roll-initiative' }
  | { readonly kind: 'blocked'; readonly reason: string };

export const GM_ROLL_INITIATIVE_PUBLIC_SUMMARY =
  'GM rolled initiative. The winning side chooses who acts first.';

/** Returns undefined for legacy battles, whose previews keep the phase table. */
export function planGmSequencedAdvancePhase(
  session: IGameSession | undefined,
): GmSequencedAdvancePhasePlan | undefined {
  if (!session?.currentState.sequencedTurns) return undefined;
  const { phase, status, initiativeWinner } = session.currentState;

  if (status !== GameStatus.Active) {
    return {
      kind: 'blocked',
      reason: 'This battle is not in play, so the phase cannot advance.',
    };
  }
  if (phase === GamePhase.Initiative && !initiativeWinner) {
    return { kind: 'roll-initiative' };
  }
  const winner = pendingInitiativeWinner(session);
  if (winner) {
    return {
      kind: 'blocked',
      reason: `The ${winner} side must first choose who acts first.`,
    };
  }
  if (!canAdvancePhase(session)) {
    const unitId = getActivePhaseUnitId(session);
    const name =
      session.units.find(({ id }) => id === unitId)?.name ?? 'A unit';
    const action = phase === GamePhase.Movement ? 'move' : 'declare';
    return {
      kind: 'blocked',
      reason: `${name} must ${action} or pass before the phase can advance.`,
    };
  }
  return { kind: 'advance', phase: nextPhase(phase, session) };
}

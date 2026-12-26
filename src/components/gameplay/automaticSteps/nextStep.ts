/**
 * What a battle waits for: the player's choice, someone else, or a step with
 * nothing to choose. An automatic step is the command its own button sends,
 * so the log cannot differ from pressing the button.
 */
import { GamePhase, GameSide, type IGameSession } from '@/types/gameplay';
import { choosesGhostTarget } from '@/utils/gameplay/electronicWarfare/ghostTargets';
import { hexDistance } from '@/utils/gameplay/hexMath';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import type { PhaseAdvanceControlProps } from '../TacticalTurnRail';

import { attackPassReason } from '../turnSequence/turnPresentation';

export type NextStep = 'choice' | 'waiting' | (() => void);

export interface INextStepInput {
  readonly session: IGameSession;
  readonly side: GameSide;
  readonly activeUnitId: string | null;
  /** False while a command is on its way or the match is paused. */
  readonly available: boolean;
  readonly advance: PhaseAdvanceControlProps | undefined;
  /** Resolves the enemy's choice where the enemy waits for the player. */
  readonly onOpponent?: () => void;
  /** Who commands a unit of this side that is not this player's to order. */
  readonly commandedBy: (unitId: string) => string | undefined;
  readonly onPass: (unitId: string) => void;
  readonly hasMeleeOption: (unitId: string) => boolean;
  readonly isHidden: (unitId: string) => boolean;
}

/** Nothing to attack: no legal attack, no pod to brush off, nobody adjacent. */
function meleeIsEmpty(unitId: string, input: INextStepInput): boolean {
  const { units } = input.session.currentState;
  const unit = units[unitId];
  return (
    !unit.iNarcPods?.length &&
    !input.hasMeleeOption(unitId) &&
    Object.values(units).every(
      (other) =>
        other.side === unit.side ||
        other.destroyed ||
        input.isHidden(other.id) ||
        hexDistance(unit.position, other.position) > 1,
    )
  );
}

export function nextStep(input: INextStepInput): NextStep {
  const { session, side, activeUnitId, available, advance, onOpponent } = input;
  const { currentState: state } = session;
  if (!available) return 'waiting';
  const winner = pendingInitiativeWinner(session);
  if (winner) return winner === side ? 'choice' : (onOpponent ?? 'waiting');
  if (
    activeUnitId &&
    state.units[activeUnitId]?.side === side &&
    !input.commandedBy(activeUnitId)
  ) {
    const empty =
      (attackPassReason(state, activeUnitId, side) !== null &&
        !choosesGhostTarget(session, activeUnitId)) ||
      (state.phase === GamePhase.PhysicalAttack &&
        meleeIsEmpty(activeUnitId, input));
    return empty ? () => input.onPass(activeUnitId) : 'choice';
  }
  if (activeUnitId) return onOpponent ?? 'waiting';
  return advance && !advance.disabled ? advance.onAdvance : 'waiting';
}

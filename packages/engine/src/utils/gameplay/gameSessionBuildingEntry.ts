/**
 * Walking or driving through a building's wall (`forceWall`). A unit it
 * destroys ends its move there.
 */
import { GamePhase } from '@/types/gameplay';

import type {
  IMidMoveCheckResult,
  MidMoveCheckHandler,
} from './gameSessionMidMoveChecks';
import type { walkedTo } from './gameSessionMoveStop';

import { forceWall } from './gameSessionForcedWall';
import { appendMovementInterrupted } from './gameSessionMoveRoll';

/** `psr` is absent for a ProtoMech, which rolls nothing and does 1 damage. */
export type IWallCheck = Omit<Parameters<MidMoveCheckHandler>[1], 'psr'> &
  Partial<Pick<Parameters<MidMoveCheckHandler>[1], 'psr'>>;

/** `walked` reads the move so far. */
export function breakThroughWall(walked: typeof walkedTo) {
  return (
    session: Parameters<MidMoveCheckHandler>[0],
    { psr, step, move }: IWallCheck,
  ): IMidMoveCheckResult => {
    const { unitId } = move.declared;
    const hex = step.to;
    if (!hex || session.currentState.units[unitId]?.destroyed)
      return { session };
    const current = forceWall(session, {
      unitId,
      hex,
      psr,
      backwards: step.direction?.includes('backward') === true,
      grid: move.grid,
      d6Roller: move.d6Roller,
      checkRoller: move.checkRoller,
      phase: GamePhase.Movement,
    });
    if (!current.currentState.units[unitId]?.destroyed) {
      return { session: current };
    }
    const { counted, ...soFar } = walked(move, step);
    const ended = {
      unitId,
      cause: 'destroyed' as const,
      at: hex,
      ...soFar,
      ...counted,
    };
    return {
      session: appendMovementInterrupted(current, ended),
      ended,
    };
  };
}
